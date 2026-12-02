import { describe, expect, it } from "vitest";
import {
  type Joints,
  type Vec2,
  DEFAULT_ARM,
  PHI_DOWN,
  deg,
  forwardKinematics,
  jointDistance,
  jointPositions,
  normalizeAngle,
} from "./kinematics";
import { MAX_JOINT_SPEED, MotionController, arrived, elbowBranch, flipViaPoint, stepToward } from "./motion";

const ARM = DEFAULT_ARM;
const DT = 1 / 60;
const FRAME_LIMIT = MAX_JOINT_SPEED * DT * Math.sqrt(3) + 1e-9; // 세 관절이 동시에 최대 속도일 때

const tiltOf = (q: Joints) => Math.abs(normalizeAngle(forwardKinematics(ARM, q).phi - PHI_DOWN));
const lowestJoint = (q: Joints) => Math.min(...jointPositions(ARM, q).slice(1).map((p) => p.y));

/** 시작점에 먼저 정착시킨 제어기 */
function settledAt(start: Vec2): MotionController {
  const mc = new MotionController(ARM, [deg(70), deg(-100), deg(-60)]);
  mc.settle(start, PHI_DOWN);
  for (let i = 0; i < 600; i++) mc.tick(DT);
  return mc;
}

/** 경로를 따라 끌고(드래그) 마지막에 놓는(settle) 시뮬레이션 — 프레임마다 지표 기록 */
function drag(path: Vec2[]) {
  const mc = settledAt(path[0]);
  let prev = mc.q;
  let maxFrameStep = 0;
  let minY = Infinity;
  let maxTiltWhileDragging = 0;
  const record = (q: Joints) => {
    maxFrameStep = Math.max(maxFrameStep, jointDistance(q, prev));
    minY = Math.min(minY, lowestJoint(q));
    prev = q;
  };
  for (const t of path) {
    mc.setTarget(t, PHI_DOWN);
    const q = mc.tick(DT);
    record(q);
    maxTiltWhileDragging = Math.max(maxTiltWhileDragging, tiltOf(q));
  }
  const end = path[path.length - 1];
  mc.settle(end, PHI_DOWN);
  for (let i = 0; i < 240; i++) record(mc.tick(DT));
  const p = forwardKinematics(ARM, mc.q);
  return { mc, maxFrameStep, minY, maxTiltWhileDragging, endError: Math.hypot(p.x - end.x, p.y - end.y), endTilt: tiltOf(mc.q) };
}

const line = (x0: number, x1: number, y: number, n = 180): Vec2[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y }));
const arch = (n = 180): Vec2[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (Math.PI * i) / n;
    return { x: 0.45 * Math.cos(a), y: 0.05 + 0.45 * Math.sin(a) };
  });

// ── 기본 이동 ────────────────────────────────────────

describe("stepToward", () => {
  it("한 프레임 이동량을 제한하고 세 관절이 동시에 도착하도록 비율을 맞춘다", () => {
    const next = stepToward([0, 0, 0], [deg(40), deg(-20), deg(10)], deg(4));
    expect(next[0]).toBeCloseTo(deg(4), 12); // 가장 많이 움직이는 관절이 최대 속도
    expect(next[1]).toBeCloseTo(deg(-2), 12); // 나머지는 같은 비율
    expect(next[2]).toBeCloseTo(deg(1), 12);
  });

  it("가까우면 바로 도착", () => {
    const goal: Joints = [deg(1), deg(1), deg(1)];
    expect(stepToward([0, 0, 0], goal, deg(4))).toEqual(goal);
    expect(arrived(goal, goal)).toBe(true);
  });
});

describe("팔꿈치 방향 / 경유 자세", () => {
  it("elbowBranch", () => {
    expect(elbowBranch([0, deg(-30), 0])).toBe(-1);
    expect(elbowBranch([0, deg(30), 0])).toBe(1);
    expect(elbowBranch([0, 0, 0])).toBe(0);
  });

  it("경유 자세는 팔을 편(q2=0) 관절 제한 안의 자세", () => {
    const via = flipViaPoint(ARM, [deg(77), deg(-99), deg(-68)], [deg(103), deg(99), deg(68)], PHI_DOWN);
    expect(via[1]).toBe(0);
    expect(via[0]).toBeCloseTo(deg(90), 12);
    expect(via[2]).toBeCloseTo(deg(-180), 12); // 손목 ±270° 라 그리퍼를 수직으로 둔 채 넘어갈 수 있음
    expect(tiltOf(via)).toBeCloseTo(0, 12);
  });
});

// ── 사용자가 보고한 문제: 반대편으로 넘어갈 때 끊김 / 멈춤 ──

describe("MotionController — 반대편으로 넘어가기", () => {
  it.each([
    ["오른쪽 → 왼쪽", 0.45, -0.45],
    ["왼쪽 → 오른쪽", -0.45, 0.45],
  ])("%s (높이 15cm): 끊김 없이, 그리퍼 수직을 유지한 채 넘어간다", (_, x0, x1) => {
    const r = drag(line(x0, x1, 0.15));
    expect(r.maxFrameStep).toBeLessThanOrEqual(FRAME_LIMIT); // 한 프레임에 튀지 않음
    expect(r.maxTiltWhileDragging).toBeLessThan(deg(1)); // 이동 내내 수직
    expect(r.endError).toBeLessThan(1e-6);
  });

  it("높은 곳(30cm): 수직이 불가능한 바깥쪽에서만 필요한 만큼 기울고 끊기지 않는다", () => {
    const r = drag(line(0.45, -0.45, 0.3));
    expect(r.maxFrameStep).toBeLessThanOrEqual(FRAME_LIMIT);
    // (±0.45, 0.3) 에서 수직이면 손목이 0.6m 밖 → 팔(0.55m)이 닿지 않아 약 34° 기울어야 함
    expect(r.endTilt).toBeGreaterThan(deg(30));
    expect(r.endTilt).toBeLessThan(deg(40));
    expect(r.endError).toBeLessThan(1e-6);
  });

  it.each([
    ["직선 5cm ←", line(0.45, -0.45, 0.05)],
    ["직선 5cm →", line(-0.45, 0.45, 0.05)],
    ["직선 15cm", line(0.45, -0.45, 0.15)],
    ["직선 30cm", line(-0.45, 0.45, 0.3)],
    ["아치", arch()],
  ])("%s: 어떤 순간에도 관절이 바닥 아래로 가지 않는다", (_, path) => {
    const r = drag(path);
    expect(r.minY).toBeGreaterThanOrEqual(-1e-9);
    expect(r.maxFrameStep).toBeLessThanOrEqual(FRAME_LIMIT);
  });
});

describe("MotionController — 놓으면 수직으로 정렬 (손목 와인드업 해소)", () => {
  it("아치로 넘어가며 손목이 한계까지 감겨도, 놓으면 수직으로 돌아온다", () => {
    const r = drag(arch());
    expect(r.endTilt).toBeLessThan(1e-6);
    expect(r.endError).toBeLessThan(1e-6);
  });

  it.each([
    ["직선 5cm", line(0.45, -0.45, 0.05)],
    ["직선 15cm", line(-0.45, 0.45, 0.15)],
  ])("%s: 놓은 뒤 수직, 목표 위치 정확", (_, path) => {
    const r = drag(path);
    expect(r.endTilt).toBeLessThan(1e-6);
    expect(r.endError).toBeLessThan(1e-6);
  });
});

describe("MotionController — 기타", () => {
  it("닿을 수 없는 목표는 무시하고 이전 목표를 유지한다", () => {
    const mc = settledAt({ x: 0.3, y: 0.1 });
    const before = mc.goal;
    const r = mc.setTarget({ x: 2, y: 2 }, PHI_DOWN);
    expect(r.ok).toBe(false);
    expect(mc.goal).toEqual(before);
  });

  it("jump 은 진행 중인 이동을 취소하고 즉시 그 자세가 된다 (슬라이더 조그)", () => {
    const mc = settledAt({ x: 0.3, y: 0.1 });
    mc.setTarget({ x: -0.3, y: 0.1 }, PHI_DOWN);
    const q: Joints = [deg(90), deg(-90), deg(0)];
    mc.jump(q);
    expect(mc.q).toEqual(q);
    expect(mc.moving).toBe(false);
  });
});
