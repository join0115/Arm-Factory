/**
 * 관절 공간 이동 — 목표 자세로 '순간이동' 하지 않고 관절 속도 한계 안에서 다가간다.
 *
 * 평면 3관절 팔이 반대편으로 넘어가며 팔꿈치 방향(q2 부호)을 바꾸려면 팔이 한 번 펴져야
 * 한다(q2 = 0). 관절을 직선 보간하면 그 순간 손목도 0° 가 되어 그리퍼가 하늘을 향하므로,
 * '팔을 위로 들어 편 경유 자세'를 거쳐 넘어간다 (산업용 로봇의 자세 재구성 동작).
 */
import {
  type ArmConfig,
  type Joints,
  type PreferOptions,
  type Vec2,
  inverseKinematicsPreferOrientation,
} from "./kinematics";

export const MAX_JOINT_SPEED = (240 * Math.PI) / 180; // rad/s (실제 소형 로봇팔 수준)

/** 한 프레임 동안 current → goal 로 최대 maxStep(rad) 만큼 이동. 세 관절이 동시에 도착하도록 동기화 */
export function stepToward(current: Joints, goal: Joints, maxStep: number): Joints {
  const diff = goal.map((g, i) => g - current[i]);
  const largest = Math.max(...diff.map(Math.abs));
  if (largest <= maxStep || largest === 0) return [...goal] as Joints;
  const ratio = maxStep / largest;
  return current.map((c, i) => c + diff[i] * ratio) as Joints;
}

/** 목표에 도착했는지 (모든 관절 오차가 tol 이하) */
export function arrived(current: Joints, goal: Joints, tol = 1e-6): boolean {
  return current.every((c, i) => Math.abs(goal[i] - c) <= tol);
}

/** 팔꿈치 방향: -1(시계 방향으로 꺾임) / 1 / 0(펴짐) */
export function elbowBranch(q: Joints, eps = 1e-6): -1 | 0 | 1 {
  return Math.abs(q[1]) < eps ? 0 : q[1] < 0 ? -1 : 1;
}

/**
 * 팔꿈치 방향을 바꾸는 이동의 경유 자세: 팔을 편 채(q2 = 0) 두 자세의 어깨 각도 사이를 향하고,
 * 손목은 선호 방향에 최대한 가깝게(관절 제한 안에서) 둔다.
 */
export function flipViaPoint(arm: ArmConfig, from: Joints, to: Joints, preferredPhi: number): Joints {
  const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));
  const q1 = clamp((from[0] + to[0]) / 2, arm.limits[0]);
  const q3 = clamp(preferredPhi - q1, arm.limits[2]);
  return [q1, 0, q3];
}

/**
 * 드래그 → 관절 움직임 제어기 (화면과 테스트가 함께 사용)
 *   setTarget(위치) : 목표 자세를 고른다 (수직 우선 IK). 팔꿈치 방향이 바뀌면 경유 자세를 끼운다.
 *   tick(dt)        : 관절 속도 한계 안에서 한 프레임 움직인 자세를 돌려준다.
 */
export class MotionController {
  q: Joints;
  goal: Joints;
  via: Joints | null = null;
  lastTilt = 0;

  constructor(
    private arm: ArmConfig,
    start: Joints,
    private maxSpeed = MAX_JOINT_SPEED,
  ) {
    this.q = [...start] as Joints;
    this.goal = [...start] as Joints;
  }

  /** 관절을 바로 지정 (슬라이더 조그) — 진행 중인 이동은 취소 */
  jump(q: Joints) {
    this.q = [...q] as Joints;
    this.goal = [...q] as Joints;
    this.via = null;
  }

  /** 목표 자세를 직접 지정 (팔꿈치 반전 버튼 등) */
  moveTo(goal: Joints, preferredPhi: number) {
    this.goal = [...goal] as Joints;
    this.planVia(preferredPhi);
  }

  setTarget(target: Vec2, preferredPhi: number, opts?: PreferOptions) {
    // 목표 자세 기준으로 골라야 이동 중에도 선택이 흔들리지 않는다
    const r = inverseKinematicsPreferOrientation(this.arm, target, preferredPhi, this.goal, opts);
    if (!r.ok) return r;
    this.goal = r.q;
    this.lastTilt = r.tilt;
    this.planVia(preferredPhi);
    return r;
  }

  /**
   * 드래그를 놓았을 때 '정렬': 연속성보다 방향을 우선해 가장 수직에 가까운 자세를 고른다.
   * 드래그 중에는 연속성을 지키느라 손목이 한계까지 감기거나(와인드업) 팔꿈치 방향 때문에
   * 기울어진 채 남을 수 있는데, 손을 떼면 손목을 풀고/팔꿈치를 바꿔 수직으로 다시 잡는다.
   */
  settle(target: Vec2, preferredPhi: number) {
    return this.setTarget(target, preferredPhi, { proximityWeight: 0.05, flipPenalty: 0 });
  }

  private planVia(preferredPhi: number) {
    const from = elbowBranch(this.q);
    const to = elbowBranch(this.goal);
    if (from !== 0 && to !== 0 && from !== to) {
      // 아직 경유 자세로 가는 중이면 유지 (어깨 각도만 새 목표에 맞춰 갱신)
      this.via = flipViaPoint(this.arm, this.q, this.goal, preferredPhi);
    } else {
      this.via = null;
    }
  }

  get moving() {
    return this.via !== null || !arrived(this.q, this.goal);
  }

  tick(dt: number): Joints {
    const maxStep = this.maxSpeed * dt;
    if (this.via) {
      this.q = stepToward(this.q, this.via, maxStep);
      if (arrived(this.q, this.via)) this.via = null;
    } else {
      this.q = stepToward(this.q, this.goal, maxStep);
    }
    return this.q;
  }
}
