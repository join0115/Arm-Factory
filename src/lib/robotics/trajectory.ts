/**
 * 궤적 계획 — 사다리꼴 속도 프로파일 (trapezoidal velocity profile)
 *
 * 관절 하나가 가속(+a) → 등속(v) → 감속(-a) 으로 움직인다.
 * 거리가 짧아 최고 속도에 닿기 전에 감속해야 하면 등속 구간이 없는 삼각형이 된다.
 * 단위: rad, rad/s, rad/s² (거리 단위만 맞으면 m 에도 그대로 쓸 수 있다)
 */
import type { Joints } from "./kinematics";

export interface Profile1D {
  distance: number; // 부호 있는 이동량
  duration: number; // 전체 시간 (s)
  vPeak: number; // 최고 속도 크기 (≥ 0)
  tAccel: number; // 가속(=감속) 구간 시간
  accel: number; // 가속도 크기
}

export interface ProfileSample {
  pos: number; // 시작점 기준 이동량
  vel: number;
  acc: number;
}

/** 한계 안에서 가장 빨리 가는 시간 */
function minDuration(D: number, vMax: number, aMax: number): number {
  if (D * aMax <= vMax * vMax) return 2 * Math.sqrt(D / aMax); // 삼각형
  return D / vMax + vMax / aMax; // 사다리꼴
}

/**
 * 사다리꼴 프로파일 만들기.
 * duration 을 주면 그 시간에 정확히 도착하도록 최고 속도를 낮춘다 (여러 관절 동기화용).
 * 이때 가속도는 aMax 그대로 쓰고, T = D/v + v/a 를 v 에 대해 푼 작은 근을 쓴다.
 */
export function trapezoidProfile(distance: number, vMax: number, aMax: number, duration?: number): Profile1D {
  if (!(vMax > 0) || !(aMax > 0)) throw new Error("속도·가속도 한계는 0보다 커야 합니다");
  const D = Math.abs(distance);
  if (D === 0) return { distance, duration: duration ?? 0, vPeak: 0, tAccel: 0, accel: aMax };

  const tMin = minDuration(D, vMax, aMax);
  const T = duration ?? tMin;
  if (T < tMin * (1 - 1e-12)) {
    throw new Error(`시간 ${T.toFixed(3)}s 는 최소 시간 ${tMin.toFixed(3)}s 보다 짧아 불가능합니다`);
  }
  const disc = Math.max(0, aMax * aMax * T * T - 4 * aMax * D);
  const vPeak = Math.min(vMax, (aMax * T - Math.sqrt(disc)) / 2);
  return { distance, duration: T, vPeak, tAccel: vPeak / aMax, accel: aMax };
}

/** 시각 t 의 위치·속도·가속도. 범위 밖은 시작/끝에 고정 */
export function sampleProfile(p: Profile1D, t: number): ProfileSample {
  const sign = Math.sign(p.distance);
  const D = Math.abs(p.distance);
  if (t <= 0 || D === 0) return { pos: 0, vel: 0, acc: 0 };
  if (t >= p.duration) return { pos: p.distance, vel: 0, acc: 0 };

  const { accel: a, tAccel: ta, vPeak: v, duration: T } = p;
  let pos: number, vel: number, acc: number;
  if (t < ta) {
    pos = 0.5 * a * t * t;
    vel = a * t;
    acc = a;
  } else if (t <= T - ta) {
    pos = 0.5 * a * ta * ta + v * (t - ta);
    vel = v;
    acc = 0;
  } else {
    const r = T - t; // 끝에서 거꾸로 재면 가속 구간과 대칭
    pos = D - 0.5 * a * r * r;
    vel = a * r;
    acc = -a;
  }
  return { pos: sign * pos, vel: sign * vel, acc: sign * acc };
}

// ── PTP (관절 이동) ─────────────────────────────────

export interface JointLimits {
  vMax: Joints;
  aMax: Joints;
}

export interface PTPPlan {
  from: Joints;
  to: Joints;
  duration: number;
  profiles: [Profile1D, Profile1D, Profile1D];
}

/** 세 관절이 동시에 출발·도착하도록: 가장 느린 관절의 최소 시간에 나머지를 맞춘다 */
export function planPTP(from: Joints, to: Joints, lim: JointLimits): PTPPlan {
  const alone = [0, 1, 2].map((i) => trapezoidProfile(to[i] - from[i], lim.vMax[i], lim.aMax[i]));
  const duration = Math.max(...alone.map((p) => p.duration));
  const profiles = [0, 1, 2].map((i) =>
    trapezoidProfile(to[i] - from[i], lim.vMax[i], lim.aMax[i], duration),
  ) as PTPPlan["profiles"];
  return { from, to, duration, profiles };
}

/** 시각 t 의 관절 각도 q 와 관절 속도 qd */
export function samplePTP(plan: PTPPlan, t: number): { q: Joints; qd: Joints } {
  const s = plan.profiles.map((p) => sampleProfile(p, t));
  return {
    q: [plan.from[0] + s[0].pos, plan.from[1] + s[1].pos, plan.from[2] + s[2].pos],
    qd: [s[0].vel, s[1].vel, s[2].vel],
  };
}
