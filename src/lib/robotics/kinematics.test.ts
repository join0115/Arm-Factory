import { describe, expect, it } from "vitest";
import {
  type ArmConfig,
  type Joints,
  DEFAULT_ARM,
  PHI_DOWN,
  aboveFloor,
  clampToLimits,
  nearestEquivalent,
  fixedOrientationWorkspace,
  inverseKinematicsFixedOrientation,
  deg,
  forwardKinematics,
  inverseKinematics,
  inverseKinematicsPosition,
  isNearSingularity,
  jointDistance,
  jointPositions,
  manipulability,
  maxReach,
  normalizeAngle,
  violatedJoints,
  withinLimits,
} from "./kinematics";

const ARM = DEFAULT_ARM;
/** 바닥 검사 없는 팔 — 역기구학 '수학' 자체를 검사할 때 (바닥은 별도 테스트) */
const MATH_ARM: ArmConfig = { ...DEFAULT_ARM, floorY: undefined };
const [L1, L2, L3] = ARM.links;

/** 재현 가능한 의사난수 (테스트가 매번 같은 값으로 돌게) */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function randomJoints(rand: () => number, arm: ArmConfig = ARM): Joints {
  return arm.limits.map(([lo, hi]) => lo + (hi - lo) * rand()) as Joints;
}

function expectPoseClose(a: { x: number; y: number; phi: number }, b: typeof a) {
  expect(a.x).toBeCloseTo(b.x, 9);
  expect(a.y).toBeCloseTo(b.y, 9);
  expect(normalizeAngle(a.phi - b.phi)).toBeCloseTo(0, 9);
}

// ── 각도 정규화 ─────────────────────────────────────

describe("normalizeAngle", () => {
  it.each([
    [0, 0],
    [Math.PI, Math.PI],
    [-Math.PI, Math.PI],
    [3 * Math.PI, Math.PI],
    [deg(190), deg(-170)],
    [deg(-190), deg(170)],
    [deg(720 + 30), deg(30)],
  ])("%f → %f", (input, expected) => {
    expect(normalizeAngle(input)).toBeCloseTo(expected, 12);
  });
});

// ── 순기구학 ────────────────────────────────────────

describe("forwardKinematics", () => {
  it("모든 관절 0° 이면 오른쪽으로 일직선", () => {
    expectPoseClose(forwardKinematics(ARM, [0, 0, 0]), { x: L1 + L2 + L3, y: 0, phi: 0 });
  });

  it("어깨 90° 면 위로 일직선", () => {
    const p = forwardKinematics(ARM, [deg(90), 0, 0]);
    expectPoseClose(p, { x: 0, y: L1 + L2 + L3, phi: deg(90) });
  });

  it("팔꿈치 90° 꺾기", () => {
    // L1 은 오른쪽, L2·L3 는 위쪽
    expectPoseClose(forwardKinematics(ARM, [0, deg(90), 0]), { x: L1, y: L2 + L3, phi: deg(90) });
  });

  it("세 관절이 서로 상쇄되면 자세는 원래대로", () => {
    const p = forwardKinematics(ARM, [deg(30), deg(-60), deg(30)]);
    expect(p.phi).toBeCloseTo(0, 12);
  });

  it("base 위치가 그대로 더해진다", () => {
    const moved = { ...ARM, base: { x: 1, y: 2 } };
    const p = forwardKinematics(moved, [0, 0, 0]);
    expect(p.x).toBeCloseTo(1 + L1 + L2 + L3, 12);
    expect(p.y).toBeCloseTo(2, 12);
  });

  it("jointPositions 는 base·팔꿈치·손목·끝점 4개이고 링크 길이가 유지된다", () => {
    const pts = jointPositions(ARM, [deg(40), deg(-70), deg(25)]);
    expect(pts).toHaveLength(4);
    for (let i = 0; i < 3; i++) {
      expect(Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y)).toBeCloseTo(ARM.links[i], 12);
    }
  });
});

// ── 역기구학 ────────────────────────────────────────

describe("inverseKinematics", () => {
  it("FK → IK → FK 왕복: 무작위 자세 500개 모두 같은 끝점으로 돌아온다", () => {
    const rand = rng(42);
    let solved = 0;
    for (let n = 0; n < 500; n++) {
      const q = randomJoints(rand);
      const pose = forwardKinematics(MATH_ARM, q);
      const elbow = q[1] <= 0 ? "up" : "down";
      const r = inverseKinematics(MATH_ARM, pose, elbow);
      expect(r.ok, `q=${q.map((v) => v.toFixed(3))}`).toBe(true);
      if (r.ok) {
        expectPoseClose(forwardKinematics(MATH_ARM, r.q), pose);
        expect(withinLimits(MATH_ARM, r.q)).toBe(true);
        solved++;
      }
    }
    expect(solved).toBe(500);
  });

  it("같은 목표에 팔꿈치 위/아래 두 해가 있고 둘 다 같은 끝점", () => {
    const target = { x: 0.3, y: 0.2, phi: 0 };
    const up = inverseKinematics(MATH_ARM, target, "up");
    const down = inverseKinematics(MATH_ARM, target, "down");
    expect(up.ok && down.ok).toBe(true);
    if (up.ok && down.ok) {
      expect(up.q[1]).toBeLessThan(0);
      expect(down.q[1]).toBeGreaterThan(0);
      expectPoseClose(forwardKinematics(ARM, up.q), target);
      expectPoseClose(forwardKinematics(ARM, down.q), target);
      // 팔꿈치 'up' 해의 팔꿈치가 실제로 더 높다
      expect(jointPositions(ARM, up.q)[1].y).toBeGreaterThan(jointPositions(ARM, down.q)[1].y);
    }
  });

  it("최대 거리보다 멀면 unreachable", () => {
    expect(inverseKinematics(ARM, { x: maxReach(ARM) + 0.01, y: 0, phi: 0 })).toEqual({
      ok: false,
      reason: "unreachable",
    });
  });

  it("손목이 너무 가까워도 unreachable (|L1-L2| 보다 안쪽)", () => {
    // 손목 위치를 base 바로 옆(0.01m)에 두는 목표
    const r = inverseKinematics(ARM, { x: 0.01 + L3, y: 0, phi: 0 });
    expect(r).toEqual({ ok: false, reason: "unreachable" });
  });

  it("다 편 자세(경계)도 풀린다", () => {
    const r = inverseKinematics(ARM, { x: L1 + L2 + L3, y: 0, phi: 0 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.q[1]).toBeCloseTo(0, 6);
  });

  it("관절 제한을 넘는 해는 joint_limit", () => {
    // 바닥 아래쪽 목표 → 어깨가 -10° 보다 더 내려가야 함
    const r = inverseKinematics(ARM, { x: 0.2, y: -0.4, phi: deg(-90) }, "up");
    expect(r).toEqual({ ok: false, reason: "joint_limit" });
  });

  it("어깨 범위(-10°~190°) 경계 근처, 170° 이상 각도도 제한 안으로 표현된다", () => {
    const q: Joints = [deg(185), deg(-20), deg(10)];
    const r = inverseKinematics(MATH_ARM, forwardKinematics(MATH_ARM, q), "up");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.q[0]).toBeCloseTo(q[0], 9);
  });
});

// ── 위치만 주는 역기구학 (마우스 드래그) ───────────

describe("inverseKinematicsPosition", () => {
  it("목표 위치에 정확히 도달한다", () => {
    const current: Joints = [deg(60), deg(-60), deg(-30)];
    const target = { x: 0.35, y: 0.25 };
    const r = inverseKinematicsPosition(ARM, target, current);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const p = forwardKinematics(ARM, r.q);
      expect(p.x).toBeCloseTo(target.x, 9);
      expect(p.y).toBeCloseTo(target.y, 9);
    }
  });

  it("조금 움직이면 관절도 조금만 바뀐다 (팔이 갑자기 뒤집히지 않음)", () => {
    const current: Joints = [deg(60), deg(-70), deg(-20)];
    const p = forwardKinematics(ARM, current);
    const r = inverseKinematicsPosition(ARM, { x: p.x + 0.005, y: p.y }, current);
    expect(r.ok).toBe(true);
    if (r.ok) expect(jointDistance(r.q, current)).toBeLessThan(deg(5));
  });

  it("연속 드래그 100스텝 동안 한 스텝도 크게 튀지 않는다", () => {
    let q: Joints = [deg(70), deg(-80), deg(-10)];
    const start = forwardKinematics(ARM, q);
    for (let i = 1; i <= 100; i++) {
      const target = { x: start.x + 0.0015 * i, y: start.y - 0.001 * i };
      // 테스트 경로 자체가 작업 공간 안이어야 의미가 있다 (처음엔 경로가 최대 거리를 넘었었음)
      expect(Math.hypot(target.x, target.y)).toBeLessThan(maxReach(ARM));
      const r = inverseKinematicsPosition(ARM, target, q);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(jointDistance(r.q, q)).toBeLessThan(deg(10));
      q = r.q;
    }
  });

  it("닿지 않는 곳은 실패", () => {
    const r = inverseKinematicsPosition(ARM, { x: 2, y: 2 }, [0, 0, 0]);
    expect(r.ok).toBe(false);
  });

  it("결과는 항상 관절 제한 안", () => {
    const rand = rng(7);
    for (let n = 0; n < 100; n++) {
      const current = randomJoints(rand);
      const target = { x: -0.5 + rand(), y: rand() * 0.6 };
      const r = inverseKinematicsPosition(ARM, target, current);
      if (r.ok) expect(withinLimits(ARM, r.q)).toBe(true);
    }
  });
});

// ── 관절 제한 / 특이점 ───────────────────────────────

describe("관절 제한", () => {
  it("범위 밖 관절 번호를 알려준다", () => {
    expect(violatedJoints(ARM, [deg(-30), 0, deg(280)])).toEqual([0, 2]);
    expect(violatedJoints(ARM, [0, 0, 0])).toEqual([]);
  });

  it("clamp 하면 범위 안으로 들어온다", () => {
    const q = clampToLimits(ARM, [deg(-90), deg(200), deg(0)]);
    expect(withinLimits(ARM, q)).toBe(true);
    expect(q[0]).toBeCloseTo(deg(-10), 12);
    expect(q[1]).toBeCloseTo(deg(150), 12);
  });

  it("경계값은 범위 안", () => {
    expect(withinLimits(ARM, [deg(-10), deg(150), deg(-120)])).toBe(true);
  });
});

describe("특이점", () => {
  it("팔꿈치를 다 펴면 조작성 0 → 특이점", () => {
    expect(manipulability([deg(45), 0, 0])).toBeCloseTo(0, 12);
    expect(isNearSingularity([deg(45), deg(3), 0])).toBe(true);
  });

  it("팔꿈치 90° 에서 조작성 최대", () => {
    expect(manipulability([0, deg(90), 0])).toBeCloseTo(1, 12);
    expect(isNearSingularity([0, deg(-90), 0])).toBe(false);
  });

  it("최대 도달 거리 = 링크 길이 합", () => {
    expect(maxReach(ARM)).toBeCloseTo(L1 + L2 + L3, 12);
  });
});


// ── 그리퍼 방향 고정 (수직 집기) ─────────────────────

describe("inverseKinematicsFixedOrientation", () => {
  const home: Joints = [deg(70), deg(-100), deg(-60)];

  it("수직 아래 방향으로 목표 위치에 정확히 도달한다", () => {
    const target = { x: 0.35, y: 0.1 };
    const r = inverseKinematicsFixedOrientation(ARM, target, PHI_DOWN, home);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const p = forwardKinematics(ARM, r.q);
      expect(p.x).toBeCloseTo(target.x, 9);
      expect(p.y).toBeCloseTo(target.y, 9);
      expect(normalizeAngle(p.phi - PHI_DOWN)).toBeCloseTo(0, 9);
      // 손목이 끝점 바로 위 (L3 만큼)에 있어야 수직
      const wrist = jointPositions(ARM, r.q)[2];
      expect(wrist.x).toBeCloseTo(target.x, 9);
      expect(wrist.y).toBeCloseTo(target.y + L3, 9);
    }
  });

  it("수직을 유지한 채 좌우로 끌어도 방향이 계속 -90° 이고 팔이 튀지 않는다", () => {
    let q = home;
    for (let i = 0; i <= 60; i++) {
      const target = { x: 0.15 + 0.005 * i, y: 0.08 };
      const r = inverseKinematicsFixedOrientation(ARM, target, PHI_DOWN, q);
      expect(r.ok, `x=${target.x}`).toBe(true);
      if (!r.ok) return;
      expect(normalizeAngle(forwardKinematics(ARM, r.q).phi - PHI_DOWN)).toBeCloseTo(0, 9);
      if (i > 0) expect(jointDistance(r.q, q)).toBeLessThan(deg(10));
      q = r.q;
    }
  });

  it("두 팔꿈치 해가 모두 가능하면 현재 자세에 가까운 쪽을 고른다 (그리퍼 수평)", () => {
    const target = { x: 0.3, y: 0.2 };
    const up = inverseKinematics(MATH_ARM, { ...target, phi: 0 }, "up");
    const down = inverseKinematics(MATH_ARM, { ...target, phi: 0 }, "down");
    expect(up.ok && down.ok).toBe(true);
    if (up.ok && down.ok) {
      const fromUp = inverseKinematicsFixedOrientation(MATH_ARM, target, 0, up.q);
      const fromDown = inverseKinematicsFixedOrientation(MATH_ARM, target, 0, down.q);
      expect(fromUp.ok && fromUp.q).toEqual(up.q);
      expect(fromDown.ok && fromDown.q).toEqual(down.q);
    }
  });

  it("손목 ±270° 덕분에 팔꿈치 '아래' 자세로도 수직 집기 가능 — 바닥에 걸리는 해는 거른다", () => {
    // 왼쪽 낮은 곳: 팔꿈치 '위' 해는 어깨가 -171° 로 팔꿈치가 바닥 아래(-47mm) → floor,
    // 팔꿈치 '아래' 해(134°/61°/75°)는 모든 관절이 바닥 위 → 가능
    const target = { x: -0.45, y: 0.05 };
    expect(inverseKinematics(ARM, { ...target, phi: PHI_DOWN }, "up")).toEqual({ ok: false, reason: "floor" });
    const r = inverseKinematicsFixedOrientation(ARM, target, PHI_DOWN, [deg(90), deg(60), deg(60)]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.q[1]).toBeGreaterThan(0);
      expect(aboveFloor(ARM, r.q)).toBe(true);
    }
  });

  it("최대 도달 거리 안이라도 수직으로는 닿지 않는 곳은 실패", () => {
    // 바닥 근처 먼 곳: 끝점까지 0.6m (< 0.65m) 이지만 손목은 (0.6, 0.1) → 0.608m > L1+L2(0.55m)
    const target = { x: 0.6, y: 0.0 };
    expect(Math.hypot(target.x, target.y)).toBeLessThan(maxReach(ARM));
    expect(inverseKinematicsFixedOrientation(ARM, target, PHI_DOWN, home).ok).toBe(false);
    // 방향이 자유라면 닿는다
    expect(inverseKinematicsPosition(ARM, target, home).ok).toBe(true);
  });

  it("작업 공간 계산과 IK 결과가 일치한다 (무작위 300점)", () => {
    const ws = fixedOrientationWorkspace(ARM, PHI_DOWN);
    const rand = rng(99);
    let inside = 0;
    for (let n = 0; n < 300; n++) {
      const t = { x: -0.7 + 1.4 * rand(), y: -0.1 + 0.8 * rand() };
      const d = Math.hypot(t.x - ws.center.x, t.y - ws.center.y);
      const r = inverseKinematicsFixedOrientation(ARM, t, PHI_DOWN, home);
      if (d > ws.rMax + 1e-6 || d < ws.rMin - 1e-6) {
        expect(r.ok).toBe(false); // 영역 밖이면 절대 풀리지 않음
      } else if (r.ok) {
        inside++;
      }
    }
    expect(inside).toBeGreaterThan(0);
  });

  it("수직 집기 작업 공간의 중심은 base 에서 L3 만큼 아래", () => {
    const ws = fixedOrientationWorkspace(ARM, PHI_DOWN);
    expect(ws.center.x).toBeCloseTo(0, 12);
    expect(ws.center.y).toBeCloseTo(-L3, 12);
    expect(ws.rMax).toBeCloseTo(L1 + L2, 12);
    expect(ws.rMin).toBeCloseTo(Math.abs(L1 - L2), 12);
  });
});

// ── 바닥 / 각도 표현 ─────────────────────────────────

describe("바닥 충돌", () => {
  it("모든 관절이 바닥 위면 OK, 하나라도 아래면 실패", () => {
    expect(aboveFloor(ARM, [deg(90), 0, 0])).toBe(true);
    expect(aboveFloor(ARM, [0, 0, 0])).toBe(true); // 바닥에 딱 붙어 있는 것은 허용
    expect(aboveFloor(ARM, [deg(-5), 0, 0])).toBe(false);
    expect(aboveFloor(ARM, [deg(30), deg(-100), 0])).toBe(false); // 팔꿈치 이후가 아래로 꺾여 바닥 밑
  });

  it("역기구학은 바닥 아래로 가는 해를 floor 로 거른다", () => {
    // 끝점은 바닥 위지만 팔꿈치가 바닥 밑으로 가야 하는 해
    const r = inverseKinematics(ARM, { x: 0.3, y: 0.2, phi: 0 }, "down");
    expect(r).toEqual({ ok: false, reason: "floor" });
  });

  it("바닥 높이를 지정하지 않으면 검사하지 않는다", () => {
    expect(aboveFloor(MATH_ARM, [deg(-5), 0, 0])).toBe(true);
  });
});

describe("nearestEquivalent (같은 방향의 다른 각도 표현)", () => {
  it("손목처럼 범위가 360° 를 넘으면 기준에 가까운 표현을 고른다", () => {
    const q: Joints = [deg(90), deg(-60), deg(100)];
    const near = nearestEquivalent(ARM, q, [deg(90), deg(-60), deg(-250)]);
    expect(near[2]).toBeCloseTo(deg(100 - 360), 12);
  });

  it("범위 밖 표현은 고르지 않는다", () => {
    const q: Joints = [deg(90), deg(-60), deg(100)];
    const near = nearestEquivalent(ARM, q, [deg(90), deg(-60), deg(500)]);
    expect(near[2]).toBeCloseTo(deg(100), 12); // 460° 는 270° 를 넘어서 안 됨
  });

  it("표현만 바뀌고 실제 자세(FK)는 같다", () => {
    const q: Joints = [deg(120), deg(40), deg(80)];
    const near = nearestEquivalent(ARM, q, [deg(120), deg(40), deg(-300)]);
    expectPoseClose(forwardKinematics(ARM, near), forwardKinematics(ARM, q));
  });
});
