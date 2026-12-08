import { describe, expect, it } from "vitest";
import { type Joints, deg } from "./kinematics";
import { type Profile1D, planPTP, samplePTP, sampleProfile, trapezoidProfile } from "./trajectory";

const EPS = 1e-9;

/** 프로파일을 촘촘히 훑으며 속도·가속도의 최대 크기와 위치 점프를 잰다 */
function scan(p: Profile1D, steps = 2000) {
  let maxV = 0;
  let maxA = 0;
  let maxJump = 0;
  let prev = sampleProfile(p, 0).pos;
  for (let i = 1; i <= steps; i++) {
    const s = sampleProfile(p, (p.duration * i) / steps);
    maxV = Math.max(maxV, Math.abs(s.vel));
    maxA = Math.max(maxA, Math.abs(s.acc));
    maxJump = Math.max(maxJump, Math.abs(s.pos - prev));
    prev = s.pos;
  }
  return { maxV, maxA, maxJump };
}

describe("trapezoidProfile — 관절 하나", () => {
  it("거리가 길면 최고 속도에 도달하는 사다리꼴: 시간 = D/v + v/a", () => {
    // D=2, v=1, a=2 → 가속 0.5s(0.25 이동) ×2 + 등속 1.5s
    const p = trapezoidProfile(2, 1, 2);
    expect(p.vPeak).toBeCloseTo(1, 12);
    expect(p.tAccel).toBeCloseTo(0.5, 12);
    expect(p.duration).toBeCloseTo(2.5, 12);
  });

  it("거리가 짧으면 최고 속도에 못 미치는 삼각형: v = √(D·a), 시간 = 2√(D/a)", () => {
    // D=0.5, v=10, a=2 → vPeak = 1 (< 10), 시간 = 1
    const p = trapezoidProfile(0.5, 10, 2);
    expect(p.vPeak).toBeCloseTo(1, 12);
    expect(p.duration).toBeCloseTo(1, 12);
    expect(p.tAccel).toBeCloseTo(0.5, 12);
  });

  it("시작·끝 위치가 정확하고 시작·끝 속도는 0", () => {
    for (const p of [trapezoidProfile(2, 1, 2), trapezoidProfile(0.5, 10, 2)]) {
      const s0 = sampleProfile(p, 0);
      const s1 = sampleProfile(p, p.duration);
      expect(s0.pos).toBeCloseTo(0, 12);
      expect(s0.vel).toBeCloseTo(0, 12);
      expect(s1.pos).toBeCloseTo(p.distance, 12);
      expect(s1.vel).toBeCloseTo(0, 12);
    }
  });

  it("어느 순간에도 속도·가속도 한계를 넘지 않고 위치가 끊기지 않음", () => {
    const vMax = 1.3;
    const aMax = 4.1;
    for (const D of [0.01, 0.3, 1, 3.7]) {
      const p = trapezoidProfile(D, vMax, aMax);
      const r = scan(p);
      expect(r.maxV).toBeLessThanOrEqual(vMax + EPS);
      expect(r.maxA).toBeLessThanOrEqual(aMax + EPS);
      // 한 칸(duration/2000) 동안 최고 속도로 가도 이 이상 못 움직임 → 점프 없음
      expect(r.maxJump).toBeLessThanOrEqual((vMax * p.duration) / 2000 + EPS);
    }
  });

  it("음수 거리(반대 방향)도 대칭으로 동작", () => {
    const p = trapezoidProfile(-2, 1, 2);
    expect(p.duration).toBeCloseTo(2.5, 12);
    expect(sampleProfile(p, p.duration).pos).toBeCloseTo(-2, 12);
    expect(sampleProfile(p, 1).vel).toBeCloseTo(-1, 12); // 등속 구간
  });

  it("거리 0이면 시간 0, 항상 제자리", () => {
    const p = trapezoidProfile(0, 1, 2);
    expect(p.duration).toBe(0);
    expect(sampleProfile(p, 0)).toEqual({ pos: 0, vel: 0, acc: 0 });
    expect(sampleProfile(p, 5).pos).toBe(0);
  });

  it("시간 범위 밖은 시작/끝에 고정", () => {
    const p = trapezoidProfile(2, 1, 2);
    expect(sampleProfile(p, -1)).toEqual({ pos: 0, vel: 0, acc: 0 });
    const after = sampleProfile(p, 99);
    expect(after.pos).toBeCloseTo(2, 12);
    expect(after.vel).toBe(0);
    expect(after.acc).toBe(0);
  });

  it("더 긴 시간을 지정하면 그 시간에 정확히 도착하도록 최고 속도를 낮춤", () => {
    const p = trapezoidProfile(2, 1, 2, 4); // 최소 2.5s 인데 4s 로
    expect(p.duration).toBeCloseTo(4, 12);
    expect(p.vPeak).toBeLessThan(1);
    expect(sampleProfile(p, 4).pos).toBeCloseTo(2, 12);
    const r = scan(p);
    expect(r.maxA).toBeLessThanOrEqual(2 + EPS);
  });

  it("최소 시간보다 짧은 시간은 물리적으로 불가 → 에러", () => {
    expect(() => trapezoidProfile(2, 1, 2, 2)).toThrow();
  });

  it("한계값이 0 이하이면 에러", () => {
    expect(() => trapezoidProfile(1, 0, 2)).toThrow();
    expect(() => trapezoidProfile(1, 1, -2)).toThrow();
  });
});

describe("planPTP — 관절 3개 동시 출발·도착", () => {
  const lim = { vMax: [deg(90), deg(120), deg(180)] as Joints, aMax: [deg(180), deg(240), deg(360)] as Joints };
  const from: Joints = [deg(30), deg(-20), deg(0)];
  const to: Joints = [deg(150), deg(10), deg(-45)];

  it("전체 시간은 가장 느린 관절의 최소 시간", () => {
    const plan = planPTP(from, to, lim);
    const alone = [0, 1, 2].map((i) => trapezoidProfile(to[i] - from[i], lim.vMax[i], lim.aMax[i]).duration);
    expect(plan.duration).toBeCloseTo(Math.max(...alone), 12);
  });

  it("세 관절 모두 같은 시간에 끝나고, 끝에서 목표 각도·속도 0", () => {
    const plan = planPTP(from, to, lim);
    for (const p of plan.profiles) expect(p.duration).toBeCloseTo(plan.duration, 12);
    const end = samplePTP(plan, plan.duration);
    for (let i = 0; i < 3; i++) {
      expect(end.q[i]).toBeCloseTo(to[i], 12);
      expect(end.qd[i]).toBeCloseTo(0, 12);
    }
    const start = samplePTP(plan, 0);
    for (let i = 0; i < 3; i++) expect(start.q[i]).toBeCloseTo(from[i], 12);
  });

  it("느린 관절에 맞춰 늦춰진 관절도 자기 한계를 지킴", () => {
    const plan = planPTP(from, to, lim);
    plan.profiles.forEach((p, i) => {
      const r = scan(p);
      expect(r.maxV).toBeLessThanOrEqual(lim.vMax[i] + EPS);
      expect(r.maxA).toBeLessThanOrEqual(lim.aMax[i] + EPS);
    });
  });

  it("이미 목표에 있으면 시간 0", () => {
    const plan = planPTP(from, from, lim);
    expect(plan.duration).toBe(0);
    expect(samplePTP(plan, 1).q).toEqual(from);
  });
});
