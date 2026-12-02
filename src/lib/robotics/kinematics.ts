/**
 * 3관절 평면 로봇팔 (3R planar arm) 기구학
 *
 * 좌표계: 로봇 기준 월드 좌표 (단위 m, x 오른쪽, y 위쪽). 화면 변환은 UI 쪽에서 한다.
 * 관절 각도 q = [q1 어깨, q2 팔꿈치, q3 손목] (rad), 각 관절은 이전 링크 기준 상대각.
 * 끝점 자세 phi = q1 + q2 + q3 (그리퍼가 바라보는 방향).
 */

export type Vec2 = { x: number; y: number };
export type Pose = Vec2 & { phi: number };
export type Joints = [number, number, number];
export type Limit = [min: number, max: number];

export interface ArmConfig {
  base: Vec2;
  links: [number, number, number]; // 링크 길이 L1, L2, L3 (m)
  limits: [Limit, Limit, Limit]; // 관절 회전 범위 (rad)
  floorY?: number; // 바닥 높이 — 팔꿈치·손목·끝점이 이보다 아래로 가면 안 됨 (없으면 검사 안 함)
}

const DEG = Math.PI / 180;
export const deg = (d: number) => d * DEG;
export const toDeg = (r: number) => r / DEG;

export const DEFAULT_ARM: ArmConfig = {
  base: { x: 0, y: 0 },
  links: [0.3, 0.25, 0.1],
  limits: [
    [deg(-10), deg(190)], // 어깨: 바닥 아래로는 거의 못 내려감
    [deg(-150), deg(150)], // 팔꿈치
    // 손목: 산업용 로봇처럼 넓게. ±120° 였을 때는 오른쪽→왼쪽으로 넘어가며 수직을 유지하려면
    // 그리퍼가 반드시 한 바퀴(360°) 돌아야 했다 (관절 합 -90° → +270°). ±270° 면 -270° 로 표현 가능.
    [deg(-270), deg(270)],
  ],
  floorY: 0,
};

/** 각도를 (-pi, pi] 로 정규화 */
export function normalizeAngle(a: number): number {
  let r = a % (2 * Math.PI);
  if (r <= -Math.PI) r += 2 * Math.PI;
  if (r > Math.PI) r -= 2 * Math.PI;
  return r;
}

// ── 순기구학 ─────────────────────────────────────────

/** 관절 각도 → 각 관절 위치 [base, 팔꿈치, 손목, 끝점] (그리기용) */
export function jointPositions(arm: ArmConfig, q: Joints): Vec2[] {
  const pts: Vec2[] = [{ ...arm.base }];
  let angle = 0;
  let { x, y } = arm.base;
  for (let i = 0; i < 3; i++) {
    angle += q[i];
    x += arm.links[i] * Math.cos(angle);
    y += arm.links[i] * Math.sin(angle);
    pts.push({ x, y });
  }
  return pts;
}

/** 순기구학: 관절 각도 → 끝점 자세 */
export function forwardKinematics(arm: ArmConfig, q: Joints): Pose {
  const end = jointPositions(arm, q)[3];
  return { x: end.x, y: end.y, phi: normalizeAngle(q[0] + q[1] + q[2]) };
}

// ── 관절 제한 ────────────────────────────────────────

export function withinLimits(arm: ArmConfig, q: Joints, eps = 1e-9): boolean {
  return q.every((qi, i) => qi >= arm.limits[i][0] - eps && qi <= arm.limits[i][1] + eps);
}

/** 제한을 넘은 관절 번호 목록 (0부터) */
export function violatedJoints(arm: ArmConfig, q: Joints): number[] {
  return q.flatMap((qi, i) => (qi < arm.limits[i][0] || qi > arm.limits[i][1] ? [i] : []));
}

export function clampToLimits(arm: ArmConfig, q: Joints): Joints {
  return q.map((qi, i) => Math.min(arm.limits[i][1], Math.max(arm.limits[i][0], qi))) as Joints;
}

/**
 * 관절 각도를 2pi 차이 나는 값 중 제한 범위 안에 들어가는 쪽으로 옮긴다.
 * (IK 는 (-pi, pi] 로 답을 주지만 어깨 범위는 190° 까지라 같은 자세가 범위 밖처럼 보일 수 있음)
 */
function wrapIntoLimits(arm: ArmConfig, q: Joints): Joints {
  return q.map((qi, i) => {
    const [lo, hi] = arm.limits[i];
    for (const c of [qi, qi + 2 * Math.PI, qi - 2 * Math.PI]) {
      if (c >= lo - 1e-9 && c <= hi + 1e-9) return c;
    }
    return qi;
  }) as Joints;
}

// ── 역기구학 ─────────────────────────────────────────

export type Elbow = "up" | "down";

export type IKResult =
  | { ok: true; q: Joints }
  | { ok: false; reason: FailReason };

export type FailReason = "unreachable" | "joint_limit" | "floor";

/** 실패 이유 중 더 구체적인 것 (닿긴 하는데 막혔다 > 아예 안 닿는다) */
function moreSpecific(a: FailReason, b: FailReason): FailReason {
  const rank = { unreachable: 0, joint_limit: 1, floor: 2 } as const;
  return rank[b] > rank[a] ? b : a;
}

/** 팔꿈치·손목·끝점이 모두 바닥 위에 있는지 */
export function aboveFloor(arm: ArmConfig, q: Joints, eps = 1e-9): boolean {
  if (arm.floorY === undefined) return true;
  return jointPositions(arm, q)
    .slice(1)
    .every((p) => p.y >= arm.floorY! - eps);
}

/**
 * 역기구학 (해석해): 끝점 자세(x, y, phi) → 관절 각도
 * 1) 손목 위치 = 끝점 - L3·(cos phi, sin phi)
 * 2) 손목까지는 2관절 팔 문제 → 코사인 법칙으로 q2, 그다음 q1
 * 3) q3 = phi - q1 - q2
 * elbow: 팔꿈치가 위로 꺾인 해(up) / 아래로 꺾인 해(down)
 */
export function inverseKinematics(arm: ArmConfig, target: Pose, elbow: Elbow = "up"): IKResult {
  const [L1, L2, L3] = arm.links;
  const wx = target.x - arm.base.x - L3 * Math.cos(target.phi);
  const wy = target.y - arm.base.y - L3 * Math.sin(target.phi);

  const c2 = (wx * wx + wy * wy - L1 * L1 - L2 * L2) / (2 * L1 * L2);
  if (c2 > 1 + 1e-9 || c2 < -1 - 1e-9) return { ok: false, reason: "unreachable" };

  const s2abs = Math.sqrt(Math.max(0, 1 - c2 * c2));
  // y 위쪽 좌표계에서 q2 < 0 이면 팔꿈치가 위로 솟는다
  const q2 = Math.atan2(elbow === "up" ? -s2abs : s2abs, Math.min(1, Math.max(-1, c2)));
  const q1 = Math.atan2(wy, wx) - Math.atan2(L2 * Math.sin(q2), L1 + L2 * Math.cos(q2));
  const q3 = target.phi - q1 - q2;

  const q = wrapIntoLimits(arm, [normalizeAngle(q1), q2, normalizeAngle(q3)]);
  if (!withinLimits(arm, q)) return { ok: false, reason: "joint_limit" };
  if (!aboveFloor(arm, q)) return { ok: false, reason: "floor" };
  return { ok: true, q };
}

/**
 * 같은 자세를 나타내는 각도 표현(±2π) 중, 관절 제한 안에서 기준 자세(ref)에 가장 가까운 것.
 * 손목처럼 회전 범위가 360° 를 넘는 관절은 같은 방향을 두 가지 각도로 표현할 수 있어서,
 * 지금 자세에 가까운 쪽을 골라야 관절이 한 바퀴 휙 돌지 않는다.
 */
export function nearestEquivalent(arm: ArmConfig, q: Joints, ref: Joints): Joints {
  return q.map((qi, i) => {
    const [lo, hi] = arm.limits[i];
    let best = qi;
    let bestD = Infinity;
    for (const k of [-2, -1, 0, 1, 2]) {
      const c = qi + 2 * Math.PI * k;
      if (c < lo - 1e-9 || c > hi + 1e-9) continue;
      const d = Math.abs(c - ref[i]);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }) as Joints;
}

export function jointDistance(a: Joints, b: Joints): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * 위치만 주어졌을 때의 역기구학 (마우스로 끝점을 끌 때 사용)
 * 3관절 평면 팔은 위치(x, y)만 정하면 자세 phi 가 자유롭다(여유 자유도 1).
 * → 현재 자세 근처의 phi 부터 넓혀가며 시도하고, 두 팔꿈치 해 중
 *   제한 안에 있으면서 **현재 관절과 가장 가까운 해**를 고른다 (팔이 갑자기 뒤집히지 않게).
 */
export function inverseKinematicsPosition(
  arm: ArmConfig,
  target: Vec2,
  current: Joints,
  stepDeg = 2,
): IKResult {
  const phi0 = current[0] + current[1] + current[2];
  let best: Joints | null = null;
  let bestCost = Infinity;
  let blocked: FailReason = "unreachable";

  for (let k = 0; k <= 180 / stepDeg; k++) {
    for (const sign of k === 0 ? [1] : [1, -1]) {
      const phi = phi0 + sign * deg(k * stepDeg);
      for (const elbow of ["up", "down"] as const) {
        const r = inverseKinematics(arm, { ...target, phi }, elbow);
        if (!r.ok) {
          blocked = moreSpecific(blocked, r.reason);
          continue;
        }
        // 자세 변화가 적은 해를 우선 (phi 변화에 작은 가중치)
        const q = nearestEquivalent(arm, r.q, current);
        const cost = jointDistance(q, current) + 0.1 * deg(k * stepDeg);
        if (cost < bestCost) {
          bestCost = cost;
          best = q;
        }
      }
    }
    // 현재 자세 근처에서 이미 답을 찾았으면 더 멀리 볼 필요 없음
    if (best && k * stepDeg >= 30) break;
  }

  if (best) return { ok: true, q: best };
  return { ok: false, reason: blocked };
}

/**
 * 그리퍼 방향을 고정한 역기구학 (위에서 수직으로 집기 등)
 * 위치와 방향(phi)을 모두 지정하므로 해는 팔꿈치 위/아래 두 개뿐 —
 * 그중 관절 제한 안에 있으면서 현재 관절과 가까운 쪽을 고른다.
 */
export function inverseKinematicsFixedOrientation(
  arm: ArmConfig,
  target: Vec2,
  phi: number,
  current: Joints,
): IKResult {
  const up = inverseKinematics(arm, { ...target, phi }, "up");
  const down = inverseKinematics(arm, { ...target, phi }, "down");
  const candidates = [up, down].filter((r): r is { ok: true; q: Joints } => r.ok);
  if (candidates.length === 0) {
    let blocked: FailReason = "unreachable";
    for (const r of [up, down]) if (!r.ok) blocked = moreSpecific(blocked, r.reason);
    return { ok: false, reason: blocked };
  }
  const near = candidates.map((c) => ({ ok: true as const, q: nearestEquivalent(arm, c.q, current) }));
  near.sort((a, b) => jointDistance(a.q, current) - jointDistance(b.q, current));
  return near[0];
}

export type PreferResult =
  | { ok: true; q: Joints; tilt: number } // tilt: 선호 방향에서 벗어난 각도 (rad, 0 이면 정확히 일치)
  | { ok: false; reason: FailReason };

export interface PreferOptions {
  stepDeg?: number; // 방향 후보 간격
  tiltWeight?: number; // 기울기 1rad 의 비용
  proximityWeight?: number; // 현재 자세에서 관절 이동 1rad 의 비용
  flipPenalty?: number; // 팔꿈치 방향(q2 부호)을 바꾸는 비용 — 경계에서 왔다갔다 하지 않게(히스테리시스)
}

/**
 * 선호 방향 역기구학 ("수직 우선") — 팔이 **가야 할 목표 자세**를 고른다.
 *
 * 그리퍼 방향 후보(선호 방향 ±180°)와 팔꿈치 두 해를 모두 풀어서
 *   비용 = tiltWeight × 기울기 + proximityWeight × 관절 이동량 + (팔꿈치 방향이 바뀌면 flipPenalty)
 * 가 가장 작은 해를 고른다.
 *
 * 평면 3관절 팔은 오른쪽과 왼쪽에서 수직으로 집는 자세의 팔꿈치 방향이 반대라서,
 * 낮은 높이에서는 두 자세를 '연속으로' 잇는 경로가 존재하지 않는다(팔을 펴야 하는데 공간이 없음).
 * → 이 함수는 목표만 고르고, 실제 움직임은 motion.ts 의 관절 속도 제한으로 부드럽게 만든다.
 *   (산업용 로봇의 자세 재구성 동작과 같은 방식)
 */
export function inverseKinematicsPreferOrientation(
  arm: ArmConfig,
  target: Vec2,
  preferredPhi: number,
  current: Joints,
  { stepDeg = 1, tiltWeight = 3, proximityWeight = 1, flipPenalty = 1 }: PreferOptions = {},
): PreferResult {
  let best: { q: Joints; tilt: number; cost: number } | null = null;
  let blocked: FailReason = "unreachable";
  const currentBranch = Math.sign(current[1]);

  for (let k = 0; k <= 180 / stepDeg; k++) {
    const tilt = deg(k * stepDeg);
    for (const sign of k === 0 || k * stepDeg === 180 ? [1] : [1, -1]) {
      const phi = preferredPhi + sign * tilt;
      for (const elbow of ["up", "down"] as const) {
        const r = inverseKinematics(arm, { ...target, phi }, elbow);
        if (!r.ok) {
          blocked = moreSpecific(blocked, r.reason);
          continue;
        }
        const q = nearestEquivalent(arm, r.q, current);
        const flipped = currentBranch !== 0 && Math.sign(q[1]) === -currentBranch;
        const cost =
          tiltWeight * tilt + proximityWeight * jointDistance(q, current) + (flipped ? flipPenalty : 0);
        if (!best || cost < best.cost) best = { q, tilt, cost };
      }
    }
  }

  if (best) return { ok: true, q: best.q, tilt: best.tilt };
  return { ok: false, reason: blocked };
}

/**
 * 연속 추종 역기구학 — 드래그용 ("수직 우선, 단 끊기지 않게")
 *
 * 마우스를 따라 즉시 움직이되, 지금 자세에서 **조금만** 움직여서 갈 수 있는 해만 고른다.
 * 그중 선호 방향(수직)에 가장 가까운 해를 선택한다.
 *  - 수직이 가능하고 가까우면 → 정확히 수직 (예전과 같은 동작)
 *  - 수직이 불가능하거나 팔꿈치를 뒤집어야 하는 곳(반대편으로 넘어갈 때) → 연속을 유지하며 살짝 기울임
 *  - 다시 수직이 가능해지면 → 드래그할 때마다 조금씩 수직으로 돌아옴
 * 한 번에 갈 수 있는 해가 없으면(닿지 않는 곳) 움직이지 않는다.
 */
export function inverseKinematicsContinuous(
  arm: ArmConfig,
  target: Vec2,
  preferredPhi: number,
  current: Joints,
  { stepDeg = 1, jumpLimits = [deg(12), deg(30), deg(60)] }: { stepDeg?: number; jumpLimits?: number[] } = {},
): PreferResult {
  const candidates: { q: Joints; tilt: number; dist: number }[] = [];
  let blocked: FailReason = "unreachable";

  for (let k = 0; k <= 180 / stepDeg; k++) {
    const tilt = deg(k * stepDeg);
    for (const sign of k === 0 || k * stepDeg === 180 ? [1] : [1, -1]) {
      for (const elbow of ["up", "down"] as const) {
        const r = inverseKinematics(arm, { ...target, phi: preferredPhi + sign * tilt }, elbow);
        if (!r.ok) {
          blocked = moreSpecific(blocked, r.reason);
          continue;
        }
        const q = nearestEquivalent(arm, r.q, current);
        candidates.push({ q, tilt, dist: jointDistance(q, current) });
      }
    }
  }

  // 가까운 해부터 단계적으로 허용 (마우스를 빨리 움직여도 따라오되, 팔이 뒤집히는 큰 점프는 금지)
  for (const limit of jumpLimits) {
    const near = candidates.filter((c) => c.dist <= limit);
    if (near.length === 0) continue;
    near.sort((a, b) => a.tilt - b.tilt || a.dist - b.dist);
    return { ok: true, q: near[0].q, tilt: near[0].tilt };
  }
  return { ok: false, reason: candidates.length > 0 ? "unreachable" : blocked };
}

export type DragPlan =
  | { kind: "track"; q: Joints; tilt: number } // 바로 따라감 (작은 이동)
  | { kind: "transition"; q: Joints; tilt: number } // 자세 전환 필요 (짧은 애니메이션)
  | { kind: "fail"; reason: FailReason };

/**
 * 드래그 한 번에 대한 결정 — "평소엔 즉시 추종, 막다른 길에서만 자세 전환"
 *  1) 지금 자세에서 조금만 움직여 갈 수 있는 해 중 가장 수직인 해 (inverseKinematicsContinuous)
 *  2) 그런 해가 없거나(막다른 길), 많이 기울어야 하는데(> tiltLimit) 훨씬 수직인 다른 자세가 있으면
 *     → 그 자세로 '전환' (팔꿈치 뒤집기 등, 화면에서 짧게 애니메이션)
 */
export function planDrag(
  arm: ArmConfig,
  target: Vec2,
  preferredPhi: number,
  current: Joints,
  { tiltLimit = deg(30), betterBy = deg(20) } = {},
): DragPlan {
  const cont = inverseKinematicsContinuous(arm, target, preferredPhi, current);
  const best = inverseKinematicsPreferOrientation(arm, target, preferredPhi, current, {
    tiltWeight: 1,
    proximityWeight: 0.01, // 방향이 우선, 같으면 가까운 쪽
    flipPenalty: 0,
  });
  if (cont.ok) {
    const shouldSwitch = best.ok && cont.tilt > tiltLimit && best.tilt < cont.tilt - betterBy;
    if (!shouldSwitch) return { kind: "track", q: cont.q, tilt: cont.tilt };
  }
  if (best.ok) return { kind: "transition", q: best.q, tilt: best.tilt };
  return { kind: "fail", reason: cont.ok ? "unreachable" : cont.reason };
}

/** 위에서 수직으로 집는 방향 (그리퍼가 -y 를 향함) */
export const PHI_DOWN = -Math.PI / 2;

/**
 * 그리퍼 방향을 phi 로 고정했을 때 끝점이 닿을 수 있는 영역 = 손목이 닿는 고리 영역을
 * L3·(cos phi, sin phi) 만큼 평행이동한 것. (관절 제한은 별도로 확인)
 */
export function fixedOrientationWorkspace(arm: ArmConfig, phi: number) {
  const [L1, L2, L3] = arm.links;
  return {
    center: { x: arm.base.x + L3 * Math.cos(phi), y: arm.base.y + L3 * Math.sin(phi) },
    rMin: Math.abs(L1 - L2),
    rMax: L1 + L2,
  };
}

// ── 작업 공간 / 특이점 ───────────────────────────────

/** 끝점이 닿을 수 있는 최대 거리 (모든 링크를 일직선으로 폈을 때) */
export function maxReach(arm: ArmConfig): number {
  return arm.links[0] + arm.links[1] + arm.links[2];
}

/**
 * 조작성 지수 (0~1): 손목 위치를 움직이는 2관절 부분의 야코비안 행렬식 |L1·L2·sin q2| 를
 * 최댓값 L1·L2 로 나눈 값. 0 에 가까울수록 특이점(팔이 다 펴지거나 완전히 접힘) —
 * 그 근처에서는 특정 방향으로 움직이려면 관절이 매우 빨리 돌아야 한다.
 */
export function manipulability(q: Joints): number {
  return Math.abs(Math.sin(q[1]));
}

export const SINGULARITY_THRESHOLD = 0.1;

export function isNearSingularity(q: Joints, threshold = SINGULARITY_THRESHOLD): boolean {
  return manipulability(q) < threshold;
}
