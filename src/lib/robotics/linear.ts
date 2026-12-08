/**
 * LIN (직선 이동) — 그리퍼 끝점이 직선을 따라 움직이고, 방향은 시작→목표로 고르게 돈다.
 *
 * 방법: 직선을 잘게(1mm / 0.25°) 나눠 각 점의 역기구학을 **미리** 풀어 관절 경로를 만든다.
 *   - 닿지 않음 / 관절 제한 / 바닥 / 한 칸에 관절이 크게 튐 → 움직이기 전에 거부 (어디서 막혔는지 함께)
 *   - 경로 진행률 s(0→1) 를 사다리꼴 프로파일로 움직인다.
 *     s 의 속도 한계 = min(그리퍼 직선속도/L, 회전속도/회전각, 관절 한계/관절 변화율) → 관절이 한계를 넘을 것 같으면 전체가 느려진다.
 *   - 가속도도 같은 방식으로 제한한다. 단, 경로가 휘어서 생기는 관절 가속도(곡률 항)는 넣지 않은 근사다.
 */
import {
  type ArmConfig,
  type FailReason,
  type Joints,
  type Pose,
  type Vec2,
  deg,
  forwardKinematics,
  inverseKinematicsFixedOrientation,
  normalizeAngle,
} from "./kinematics";
import { type JointLimits, type Profile1D, sampleProfile, trapezoidProfile } from "./trajectory";

export interface LinLimits {
  v: number; // 그리퍼 직선 속도 한계 (m/s)
  a: number; // 그리퍼 직선 가속도 한계 (m/s²)
  w: number; // 그리퍼 회전 속도 한계 (rad/s)
  alpha: number; // 그리퍼 회전 가속도 한계 (rad/s²)
  joints: JointLimits;
  maxStepRad?: number; // 한 칸에서 허용하는 관절 변화 (기본 5°) — 넘으면 "급한 자세 변화"
}

export const LIN_STEP_M = 0.001;
export const LIN_STEP_RAD = deg(0.25);
export const DEFAULT_MAX_STEP = deg(5);

export type LinFail = FailReason | "jump";

export interface LINPlan {
  from: Joints;
  to: Joints;
  duration: number;
  profile: Profile1D; // 진행률 s (0→1) 의 프로파일
  path: Joints[]; // s = i/(N) 에서의 관절 각도, path[0] = from
}

export type LINResult =
  | { ok: true; plan: LINPlan }
  | { ok: false; reason: LinFail; at: number; point: Vec2 }; // at: 막힌 지점의 진행률 (0~1)

export function planLIN(arm: ArmConfig, from: Joints, target: Pose, lim: LinLimits): LINResult {
  const start = forwardKinematics(arm, from);
  const dx = target.x - start.x;
  const dy = target.y - start.y;
  const L = Math.hypot(dx, dy);
  const dphi = normalizeAngle(target.phi - start.phi); // 짧은 쪽으로 회전
  const N = Math.ceil(Math.max(L / LIN_STEP_M, Math.abs(dphi) / LIN_STEP_RAD) - 1e-9);
  const maxStep = lim.maxStepRad ?? DEFAULT_MAX_STEP;

  // 0) 목표 자체를 먼저 검사 — 경로만 따라가면 팔이 쭉 펴지기 직전(특이점)의 '급한 변화'가
  //    먼저 걸려서 진짜 원인(목표가 안 닿음)을 가린다
  const goal = { x: target.x, y: target.y };
  const end = inverseKinematicsFixedOrientation(arm, goal, start.phi + dphi, from);
  if (!end.ok) return { ok: false, reason: end.reason, at: 1, point: goal };

  // 1) 관절 경로를 미리 풀며 검사
  const path: Joints[] = [from];
  for (let i = 1; i <= N; i++) {
    const s = i / N;
    const point = { x: start.x + dx * s, y: start.y + dy * s };
    const prev = path[i - 1];
    const r = inverseKinematicsFixedOrientation(arm, point, start.phi + dphi * s, prev);
    if (!r.ok) return { ok: false, reason: r.reason, at: s, point };
    if (r.q.some((qi, j) => Math.abs(qi - prev[j]) > maxStep)) return { ok: false, reason: "jump", at: s, point };
    path.push(r.q);
  }

  // 2) 진행률 s 의 속도·가속도 한계: 모든 한계 중 가장 빡빡한 것
  const rate = [0, 0, 0]; // 관절별 |dq/ds| 의 최댓값
  for (let i = 1; i <= N; i++) for (let j = 0; j < 3; j++) rate[j] = Math.max(rate[j], Math.abs(path[i][j] - path[i - 1][j]) * N);
  const vS = Math.min(lim.v / L, lim.w / Math.abs(dphi), ...rate.map((g, j) => lim.joints.vMax[j] / g));
  const aS = Math.min(lim.a / L, lim.alpha / Math.abs(dphi), ...rate.map((g, j) => lim.joints.aMax[j] / g));

  const profile = N === 0 ? trapezoidProfile(0, 1, 1) : trapezoidProfile(1, vS, aS);
  return { ok: true, plan: { from, to: path[N], duration: profile.duration, profile, path } };
}

/** 시각 t 의 관절 각도와 관절 속도 (경로 칸 사이는 직선 보간) */
export function sampleLIN(plan: LINPlan, t: number): { q: Joints; qd: Joints } {
  const N = plan.path.length - 1;
  if (N === 0) return { q: [...plan.from], qd: [0, 0, 0] };
  const { pos: s, vel: sd } = sampleProfile(plan.profile, t);
  const i = Math.min(N - 1, Math.floor(s * N));
  const f = s * N - i;
  const a = plan.path[i];
  const b = plan.path[i + 1];
  const q = [0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * f) as Joints;
  const qd = [0, 1, 2].map((j) => (b[j] - a[j]) * N * sd) as Joints;
  return { q, qd };
}
