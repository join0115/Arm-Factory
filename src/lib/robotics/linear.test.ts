import { describe, expect, it } from "vitest";
import {
  type Joints,
  type Pose,
  DEFAULT_ARM as ARM,
  PHI_DOWN,
  deg,
  forwardKinematics,
  inverseKinematicsFixedOrientation,
  normalizeAngle,
} from "./kinematics";
import { type LinLimits, type LINPlan, planLIN, sampleLIN } from "./linear";

const LIM: LinLimits = {
  v: 0.2, // m/s
  a: 0.5, // m/s²
  w: deg(90), // 그리퍼 회전 rad/s
  alpha: deg(180),
  joints: { vMax: [deg(90), deg(120), deg(180)], aMax: [deg(180), deg(240), deg(360)] },
};

/** 그리퍼가 (x, y) 에서 phi 방향일 때의 관절 각도 (테스트 시작 자세 만들기) */
function at(x: number, y: number, phi = PHI_DOWN): Joints {
  const r = inverseKinematicsFixedOrientation(ARM, { x, y }, phi, [deg(60), deg(-60), deg(-90)]);
  if (!r.ok) throw new Error(`테스트 준비 실패: (${x}, ${y}) ${r.reason}`);
  return r.q;
}

function mustPlan(from: Joints, target: Pose, lim = LIM): LINPlan {
  const r = planLIN(ARM, from, target, lim);
  if (!r.ok) throw new Error(`계획 실패: ${r.reason} at ${r.at}`);
  return r.plan;
}

/** 시간축으로 촘촘히 훑으며 그리퍼 위치·방향, 그리퍼 속도, 관절 속도 측정 */
function scan(plan: LINPlan, steps = 1000) {
  const poses: Pose[] = [];
  const qds: Joints[] = [];
  let maxToolSpeed = 0;
  for (let i = 0; i <= steps; i++) {
    const t = (plan.duration * i) / steps;
    const s = sampleLIN(plan, t);
    const p = forwardKinematics(ARM, s.q);
    if (i > 0) {
      const prev = poses[i - 1];
      maxToolSpeed = Math.max(maxToolSpeed, Math.hypot(p.x - prev.x, p.y - prev.y) / (plan.duration / steps));
    }
    poses.push(p);
    qds.push(s.qd);
  }
  return { poses, qds, maxToolSpeed };
}

describe("planLIN — 그리퍼 직선 이동", () => {
  it("수직 하강: 그리퍼가 직선 위에 있고 방향(수직)이 유지되며 목표에 정확히 도착", () => {
    const plan = mustPlan(at(0.35, 0.25), { x: 0.35, y: 0.1, phi: PHI_DOWN });
    const { poses } = scan(plan);
    for (const p of poses) {
      expect(Math.abs(p.x - 0.35)).toBeLessThan(1e-4); // 직선에서 0.1mm 이내
      expect(Math.abs(p.phi - PHI_DOWN)).toBeLessThan(deg(0.1));
    }
    const end = forwardKinematics(ARM, sampleLIN(plan, plan.duration).q);
    expect(end.x).toBeCloseTo(0.35, 6);
    expect(end.y).toBeCloseTo(0.1, 6);
  });

  it("그리퍼 속도가 한계를 넘지 않고, 시간은 최소 L/v 이상", () => {
    const plan = mustPlan(at(0.35, 0.15), { x: -0.35, y: 0.15, phi: PHI_DOWN });
    expect(plan.duration).toBeGreaterThanOrEqual(0.7 / LIM.v);
    const { maxToolSpeed } = scan(plan);
    expect(maxToolSpeed).toBeLessThanOrEqual(LIM.v * 1.01);
  });

  it("시작·끝에서 관절 속도 0", () => {
    const plan = mustPlan(at(0.35, 0.25), { x: 0.35, y: 0.1, phi: PHI_DOWN });
    for (const t of [0, plan.duration]) for (const v of sampleLIN(plan, t).qd) expect(v).toBeCloseTo(0, 12);
  });

  it("관절 속도가 각 관절 한계를 넘지 않음 (넘을 것 같으면 전체를 늦춤)", () => {
    const slow: LinLimits = { ...LIM, joints: { ...LIM.joints, vMax: [deg(5), deg(5), deg(5)] } };
    const from = at(0.35, 0.15);
    const target = { x: -0.35, y: 0.15, phi: PHI_DOWN };
    const normal = mustPlan(from, target);
    const slowed = mustPlan(from, target, slow);
    expect(slowed.duration).toBeGreaterThan(normal.duration);
    for (const [plan, lim] of [[normal, LIM], [slowed, slow]] as const) {
      for (const qd of scan(plan).qds) {
        for (let i = 0; i < 3; i++) expect(Math.abs(qd[i])).toBeLessThanOrEqual(lim.joints.vMax[i] + 1e-9);
      }
    }
  });

  it("그리퍼 회전만 할 때: 시간 ≥ 회전각/w, 위치는 제자리", () => {
    const plan = mustPlan(at(0.3, 0.2), { x: 0.3, y: 0.2, phi: PHI_DOWN + deg(30) });
    expect(plan.duration).toBeGreaterThanOrEqual(deg(30) / LIM.w);
    for (const p of scan(plan).poses) {
      expect(Math.abs(p.x - 0.3)).toBeLessThan(1e-4);
      expect(Math.abs(p.y - 0.2)).toBeLessThan(1e-4);
    }
  });

  it("회전은 짧은 쪽으로: -90° → 170° 는 +260° 가 아니라 -100°", () => {
    const plan = mustPlan(at(0.3, 0.2), { x: 0.3, y: 0.2, phi: deg(170) - 2 * Math.PI });
    const { poses } = scan(plan);
    // forwardKinematics 의 phi 는 (-180°, 180°] 로 정규화되므로 -190° 가 +170° 로 보인다 → 시작 방향 기준 차이로 비교
    for (const p of poses) {
      const turned = normalizeAngle(p.phi - PHI_DOWN);
      expect(turned).toBeLessThanOrEqual(1e-6); // +쪽으로 돌지 않음
      expect(turned).toBeGreaterThanOrEqual(-deg(100) - 1e-6);
    }
  });

  it("움직일 필요가 없으면 시간 0", () => {
    const from = at(0.3, 0.2);
    const plan = mustPlan(from, forwardKinematics(ARM, from));
    expect(plan.duration).toBe(0);
  });
});

describe("planLIN — 미리 검사해서 거부", () => {
  it("낮게(5cm) 횡단하면 중간에 관절 제한 → 몇 % 지점인지와 함께 거부", () => {
    const r = planLIN(ARM, at(0.35, 0.05), { x: -0.35, y: 0.05, phi: PHI_DOWN }, LIM);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("joint_limit");
    expect(r.at).toBeGreaterThan(0.4);
    expect(r.at).toBeLessThan(0.6);
    expect(r.point.y).toBeCloseTo(0.05, 6);
  });

  it("닿지 않는 목표는 경로보다 먼저 '목표 자체가 안 닿음'으로 거부 (at = 1)", () => {
    // 경로만 따라가면 팔이 쭉 펴지기 직전(특이점)에서 '급한 변화'가 먼저 걸린다 → 목표를 먼저 검사해야 원인이 정확
    const r = planLIN(ARM, at(0.3, 0.2), { x: 1, y: 1, phi: PHI_DOWN }, LIM);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("unreachable");
    expect(r.at).toBe(1);
    expect(r.point).toEqual({ x: 1, y: 1 });
  });

  it("한 칸(1mm)에 관절이 기준보다 많이 바뀌면 '급한 자세 변화'로 거부", () => {
    // 수직 하강은 1mm 당 약 0.3° 변화 → 기준을 0.1° 로 낮추면 걸려야 한다
    const r = planLIN(ARM, at(0.35, 0.25), { x: 0.35, y: 0.1, phi: PHI_DOWN }, { ...LIM, maxStepRad: deg(0.1) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("jump");
    // 기본 기준(5°)에서는 통과
    expect(planLIN(ARM, at(0.35, 0.25), { x: 0.35, y: 0.1, phi: PHI_DOWN }, LIM).ok).toBe(true);
  });
});
