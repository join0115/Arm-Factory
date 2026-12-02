/**
 * 드래그 중 '자세 전환' 이동 — 반대편으로 넘어갈 때처럼 지금 자세로는 더 갈 수 없을 때만 쓴다.
 * (평소 드래그는 kinematics.planDrag 의 'track' 결과를 즉시 반영)
 *
 * 관절을 직선으로 보간해 짧게(0.1~0.5초) 이동하고, 곧장 가면 바닥을 뚫는 경우에만
 * 팔을 위로 편 경유 자세를 거친다 (산업용 로봇의 자세 재구성과 같은 방식).
 */
import { type ArmConfig, type Joints, aboveFloor } from "./kinematics";

export const TRANSITION_SPEED = (540 * Math.PI) / 180; // rad/s — 전환은 빠르게
export const TRANSITION_MIN_TIME = 0.12; // s

/** 팔을 편(q2 = 0) 경유 자세: 두 자세의 어깨 각도 사이를 향하고, 손목은 선호 방향에 가깝게 */
export function flipViaPoint(arm: ArmConfig, from: Joints, to: Joints, preferredPhi: number): Joints {
  const clamp = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));
  const q1 = clamp((from[0] + to[0]) / 2, arm.limits[0]);
  const q3 = clamp(preferredPhi - q1, arm.limits[2]);
  return [q1, 0, q3];
}

/**
 * 관절 직선 보간 경로가 바닥을 뚫는지.
 * 검사 간격은 관절 변화 0.5° 마다 한 번 (고정 24점이면 145° 구간에서 6° 간격이 되어,
 * 점 사이로 0.1mm 파고드는 경우를 놓쳤음 — 테스트로 발견)
 */
export function pathHitsFloor(arm: ArmConfig, from: Joints, to: Joints, stepRad = (0.5 * Math.PI) / 180): boolean {
  if (arm.floorY === undefined) return false;
  const maxChange = Math.max(...from.map((f, k) => Math.abs(to[k] - f)));
  const samples = Math.max(24, Math.ceil(maxChange / stepRad));
  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const q = from.map((f, k) => f + (to[k] - f) * t) as Joints;
    if (!aboveFloor(arm, q)) return true;
  }
  return false;
}

/** 빠른 거친 검사(약 6° 간격) → 통과한 것만 정밀 검사(0.5° 간격) */
function segmentSafe(arm: ArmConfig, a: Joints, b: Joints): boolean {
  return !pathHitsFloor(arm, a, b, (6 * Math.PI) / 180) && !pathHitsFloor(arm, a, b);
}

/**
 * 자세 전환 경로 (지나갈 자세 목록, 마지막이 목표). 바닥을 뚫을 때만 경유 자세를 넣는다.
 * 경유 자세를 격자(어깨 15°, 팔꿈치 45°, 손목 30° 간격)로 탐색해서 두 구간 모두 바닥 위인 것 중
 * 관절 이동량이 가장 적은 것을 쓴다. 한 개로 안 되면 두 개(출발 쪽 들기 → 목표 쪽 들기)를 탐색한다.
 */
export function transitionPath(arm: ArmConfig, from: Joints, to: Joints, preferredPhi: number): Joints[] {
  if (!pathHitsFloor(arm, from, to)) return [to];
  const grid = viaGrid(arm, preferredPhi);
  const travel = (a: Joints, b: Joints) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  const safe = (a: Joints, b: Joints) => segmentSafe(arm, a, b);

  // 이동량이 적은 순으로 정렬해 두고 처음 통과하는 것을 쓴다 (= 안전한 것 중 최선, 대부분 몇 개만 검사)
  const ranked = grid
    .map((v) => ({ v, cost: travel(from, v) + travel(v, to) }))
    .sort((x, y) => x.cost - y.cost);
  for (const { v } of ranked) {
    if (safe(from, v) && safe(v, to)) return [v, to];
  }

  // 경유 두 개: 출발에서 안전하게 갈 수 있는 자세 → 목표로 안전하게 갈 수 있는 자세
  let best: { path: Joints[]; cost: number } | null = null;
  const fromSide = grid.filter((v) => safe(from, v));
  const toSide = grid.filter((v) => safe(v, to));
  for (const a of fromSide) {
    for (const b of toSide) {
      const cost = travel(from, a) + travel(a, b) + travel(b, to);
      if (best && cost >= best.cost) continue;
      if (safe(a, b)) best = { path: [a, b, to], cost };
    }
  }
  if (best) return best.path;
  return [to]; // 안전한 경로를 못 찾음 (관측되지 않음 — 테스트로 감시)
}

const gridCache = new Map<string, Joints[]>();

/** 바닥 위에 있는 경유 자세 격자 (팔·선호방향별로 한 번만 계산) */
function viaGrid(arm: ArmConfig, preferredPhi: number): Joints[] {
  const key = `${arm.limits.flat().join(",")}|${arm.links.join(",")}|${arm.floorY}|${preferredPhi}`;
  const cached = gridCache.get(key);
  if (cached) return cached;
  const deg = Math.PI / 180;
  const out: Joints[] = [flipViaPoint(arm, [Math.PI / 2, 0, 0], [Math.PI / 2, 0, 0], preferredPhi)];
  const range = ([lo, hi]: [number, number], step: number) => {
    const vals: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) vals.push(v);
    return vals;
  };
  for (const q1 of range(arm.limits[0], 15 * deg)) {
    for (const q2 of range(arm.limits[1], 45 * deg)) {
      for (const q3 of range(arm.limits[2], 30 * deg)) {
        const q: Joints = [q1, q2, q3];
        if (aboveFloor(arm, q)) out.push(q);
      }
    }
  }
  gridCache.set(key, out);
  return out;
}

/** 경로를 따라가는 데 걸리는 시간 (구간마다 가장 많이 움직이는 관절 기준) */
export function transitionDuration(from: Joints, path: Joints[]): number {
  let total = 0;
  let prev = from;
  for (const q of path) {
    total += Math.max(...q.map((v, i) => Math.abs(v - prev[i]))) / TRANSITION_SPEED;
    prev = q;
  }
  return Math.max(TRANSITION_MIN_TIME, total);
}

/** 진행률 s(0~1) 지점의 자세 — 구간별 관절 직선 보간 + 부드러운 가감속(smoothstep) */
export function sampleTransition(from: Joints, path: Joints[], s: number): Joints {
  const e = s <= 0 ? 0 : s >= 1 ? 1 : s * s * (3 - 2 * s);
  const points = [from, ...path];
  const seg = Math.min(points.length - 2, Math.floor(e * (points.length - 1)));
  const local = e * (points.length - 1) - seg;
  const a = points[seg];
  const b = points[seg + 1];
  return a.map((v, i) => v + (b[i] - v) * local) as Joints;
}
