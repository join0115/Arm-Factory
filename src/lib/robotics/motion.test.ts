import { describe, expect, it } from "vitest";
import {
  type Joints,
  type Vec2,
  DEFAULT_ARM,
  PHI_DOWN,
  deg,
  forwardKinematics,
  inverseKinematicsFixedOrientation,
  jointDistance,
  jointPositions,
  normalizeAngle,
  planDrag,
} from "./kinematics";
import { flipViaPoint, pathHitsFloor, sampleTransition, transitionDuration, transitionPath } from "./motion";

const ARM = DEFAULT_ARM;
const tiltOf = (q: Joints) => Math.abs(normalizeAngle(forwardKinematics(ARM, q).phi - PHI_DOWN));
const lowestJoint = (q: Joints) => Math.min(...jointPositions(ARM, q).slice(1).map((p) => p.y));

/**
 * 드래그 시뮬레이션: 마우스 경로를 따라 planDrag 를 적용한다.
 * 'track' 은 즉시 반영, 'transition' 은 전환 경로를 샘플링해 바닥 충돌까지 검사한 뒤 도착한 것으로 본다.
 */
function drag(path: Vec2[]) {
  let q: Joints = [deg(70), deg(-100), deg(-60)];
  const s = inverseKinematicsFixedOrientation(ARM, path[0], PHI_DOWN, q);
  if (s.ok) q = s.q;
  let holds = 0;
  let transitions = 0;
  let maxTrackStep = 0;
  let minY = lowestJoint(q);
  for (const t of path) {
    const plan = planDrag(ARM, t, PHI_DOWN, q);
    if (plan.kind === "fail") {
      holds++;
      continue;
    }
    if (plan.kind === "transition") {
      transitions++;
      const p = transitionPath(ARM, q, plan.q, PHI_DOWN);
      for (let k = 0; k <= 40; k++) minY = Math.min(minY, lowestJoint(sampleTransition(q, p, k / 40)));
    } else {
      maxTrackStep = Math.max(maxTrackStep, jointDistance(plan.q, q));
    }
    q = plan.q;
    minY = Math.min(minY, lowestJoint(q));
  }
  const end = path[path.length - 1];
  const p = forwardKinematics(ARM, q);
  return { q, holds, transitions, maxTrackStep, minY, endTilt: tiltOf(q), endError: Math.hypot(p.x - end.x, p.y - end.y) };
}

const line = (x0: number, x1: number, y: number, n = 180): Vec2[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y }));
const arch = (n = 180): Vec2[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (Math.PI * i) / n;
    return { x: 0.45 * Math.cos(a), y: 0.05 + 0.45 * Math.sin(a) };
  });

// ── 평소 드래그는 예전과 똑같이: 즉시 추종 + 정확히 수직 ──

describe("planDrag — 평소 드래그", () => {
  it("수직 잡기 범위 안에서는 정확히 수직, 전환 없이 즉시 따라간다", () => {
    const path = Array.from({ length: 181 }, (_, i) => ({ x: 0.15 + (0.3 * i) / 180, y: 0.1 + 0.1 * Math.sin(i / 20) }));
    const r = drag(path);
    expect(r.transitions).toBe(0);
    expect(r.holds).toBe(0);
    expect(r.endTilt).toBeLessThan(1e-9);
    expect(r.endError).toBeLessThan(1e-9);
    expect(r.maxTrackStep).toBeLessThan(deg(5));
  });

  it("마우스를 빨리 움직여도(한 번에 3cm) 따라간다", () => {
    const r = drag(line(0.45, -0.45, 0.15, 30));
    expect(r.holds).toBe(0);
    expect(r.endError).toBeLessThan(1e-9);
  });
});

// ── 사용자가 보고한 문제: 반대편으로 넘어갈 때 뚝 끊김 / 멈춤 ──

describe("planDrag — 반대편으로 넘어가기", () => {
  it.each([
    ["오른쪽 → 왼쪽", 0.45, -0.45],
    ["왼쪽 → 오른쪽", -0.45, 0.45],
  ])("%s (높이 15cm): 전환 없이 수직을 유지한 채 이어서 넘어간다", (_, x0, x1) => {
    const r = drag(line(x0, x1, 0.15));
    expect(r.transitions).toBe(0);
    expect(r.holds).toBe(0);
    expect(r.maxTrackStep).toBeLessThan(deg(5));
    expect(r.endTilt).toBeLessThan(1e-9);
  });

  it.each([
    ["낮게 5cm ←", line(0.45, -0.45, 0.05)],
    ["낮게 5cm →", line(-0.45, 0.45, 0.05)],
    ["높게 30cm →", line(-0.45, 0.45, 0.3)],
    ["아치", arch()],
    ["아치 + 되돌아오기", [...arch(), ...line(-0.45, 0.45, 0.1)]],
  ])("%s: 멈추지 않고 끝까지 따라가며, 자세 전환은 몇 번 안 된다", (_, path) => {
    const r = drag(path);
    // 받침대 바로 위(5cm) 몇 점은 물리적으로 닿지 않음 → 그 점에서만 잠깐 멈춤
    expect(r.holds).toBeLessThanOrEqual(3);
    expect(r.transitions).toBeLessThanOrEqual(3);
    expect(r.endError).toBeLessThan(1e-9);
  });

  it.each([
    ["낮게 5cm", line(0.45, -0.45, 0.05)],
    ["아치", arch()],
    ["아치 + 되돌아오기", [...arch(), ...line(-0.45, 0.45, 0.1)]],
  ])("%s: 넘어간 뒤 수직이 가능한 곳에서는 다시 수직", (_, path) => {
    expect(drag(path).endTilt).toBeLessThan(1e-9);
  });

  it.each([
    ["낮게 5cm", line(0.45, -0.45, 0.05)],
    ["높게 30cm", line(-0.45, 0.45, 0.3)],
    ["아치 + 되돌아오기", [...arch(), ...line(-0.45, 0.45, 0.1)]],
  ])("%s: 자세 전환 도중에도 관절이 바닥 아래로 가지 않는다", (_, path) => {
    expect(drag(path).minY).toBeGreaterThanOrEqual(-1e-9);
  });

  it("수직이 물리적으로 불가능한 곳(30cm 높이, 45cm 바깥)은 필요한 만큼만(약 34°) 기운다", () => {
    const r = drag(line(-0.45, 0.45, 0.3));
    expect(r.endTilt).toBeGreaterThan(deg(30));
    expect(r.endTilt).toBeLessThan(deg(40));
  });

  it("닿지 않는 곳은 fail (움직이지 않음)", () => {
    expect(planDrag(ARM, { x: 2, y: 2 }, PHI_DOWN, [deg(70), deg(-100), deg(-60)]).kind).toBe("fail");
  });
});

// ── 자세 전환 경로 ─────────────────────────────────────

describe("자세 전환 경로", () => {
  const right: Joints = [deg(77), deg(-99), deg(-68)];
  const left: Joints = [deg(103), deg(99), deg(68)];

  it("경유 자세는 팔을 편(q2=0) 관절 제한 안의 자세, 손목 ±270° 라 그리퍼는 수직", () => {
    const via = flipViaPoint(ARM, right, left, PHI_DOWN);
    expect(via[1]).toBe(0);
    expect(via[0]).toBeCloseTo(deg(90), 12);
    expect(tiltOf(via)).toBeCloseTo(0, 12);
  });

  it("곧장 가도 바닥에 안 닿으면 경유 없이 바로 간다", () => {
    const a: Joints = [deg(80), deg(-90), deg(-80)];
    const b: Joints = [deg(70), deg(-100), deg(-60)];
    expect(pathHitsFloor(ARM, a, b)).toBe(false);
    expect(transitionPath(ARM, a, b, PHI_DOWN)).toEqual([b]);
  });

  it("좌우 대칭 자세 사이(낮은 곳)는 곧장 가도 팔이 위로 들려서 바닥에 안 닿는다", () => {
    const a = inverseKinematicsFixedOrientation(ARM, { x: 0.45, y: 0.02 }, PHI_DOWN, [deg(30), deg(-60), deg(-60)]);
    const b = inverseKinematicsFixedOrientation(ARM, { x: -0.45, y: 0.02 }, PHI_DOWN, [deg(150), deg(60), deg(60)]);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(pathHitsFloor(ARM, a.q, b.q)).toBe(false); // 중간 자세 ≈ 90°/0°/0° (똑바로 위)
  });

  it("곧장 가면 바닥을 뚫는 자세 쌍에서는 경유 자세를 넣고, 그 경로는 바닥 위", () => {
    // 둘 다 바닥 위인데 직선 보간이 바닥을 뚫는 쌍을 고정 시드 난수로 찾는다
    let seed = 12345;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const randomPose = (): Joints => ARM.limits.map(([lo, hi]) => lo + (hi - lo) * rand()) as Joints;
    let checked = 0;
    let found = 0;
    let fallbacks = 0;
    for (let n = 0; n < 200000 && found < 200; n++) {
      const a = randomPose();
      const b = randomPose();
      // 고르기: 6° 거친 검사로 뚫는 쌍만 남기고 정밀(0.5°) 검사로 확인 — 안 뚫는 대부분의 쌍을 정밀 검사하면 CI 5초 초과
      if (lowestJoint(a) < 0 || lowestJoint(b) < 0 || !pathHitsFloor(ARM, a, b, (6 * Math.PI) / 180) || !pathHitsFloor(ARM, a, b)) continue;
      found++;
      const path = transitionPath(ARM, a, b, PHI_DOWN);
      expect(path.length).toBeGreaterThanOrEqual(2); // 경유 1개, 드물게 2개
      fallbacks += path.length === 3 ? 1 : 0;
      for (let k = 0; k <= 60; k++) {
        if (lowestJoint(sampleTransition(a, path, k / 60)) >= -1e-9) checked++;
      }
    }
    expect(found).toBe(200);
    // 경유 자세를 넣은 경로의 모든 샘플이 바닥 위여야 한다
    expect(checked).toBe(200 * 61);
    console.log(`[via] 바닥 충돌 쌍 ${found}개 중 경유 2개 필요: ${fallbacks}개`);
  });

  it("전환은 짧다 (0.12초 이상, 큰 전환도 1초 이내)", () => {
    expect(transitionDuration(right, [right])).toBeCloseTo(0.12, 12);
    const d = transitionDuration(right, transitionPath(ARM, right, left, PHI_DOWN));
    expect(d).toBeGreaterThanOrEqual(0.12);
    expect(d).toBeLessThan(1);
  });

  it("진행률 0 은 출발, 1 은 도착, 중간은 부드럽게(가감속)", () => {
    const path = [left];
    expect(sampleTransition(right, path, 0)).toEqual(right);
    expect(sampleTransition(right, path, 1)).toEqual(left);
    const early = sampleTransition(right, path, 0.1);
    // smoothstep: 처음 10% 시간에는 거리의 10% 보다 적게 움직임 (천천히 출발)
    expect(Math.abs(early[1] - right[1])).toBeLessThan(0.1 * Math.abs(left[1] - right[1]));
  });
});
