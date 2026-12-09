/** 테스트 전용 도우미: 정조준 플레이어의 조작 (crane·game·arcade·line 테스트가 같이 씀) */
import { type CraneState, DEFAULT_CRANE as C, type PitItem } from "./crane";

type Dir = -1 | 0 | 1;

/** 집게(대차)에서 평면 거리로 가장 가까운 인형 */
export function nearestItem(c: CraneState): PitItem {
  return [...c.pit].sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z))[0];
}

/** 한 축: 멈춤 거리(v²/2a)보다 멀면 그쪽으로, 아니면 손을 뗌 */
const axis = (pos: number, v: number, goal: number): Dir => {
  const gap = Math.max((v * v) / (2 * C.aMax), 0.002);
  return goal - pos > gap ? 1 : pos - goal > gap ? -1 : 0;
};

/** 목표 위로 가는 버튼 (두 축 동시). 도착해서 멈췄으면 null */
export function aimInput(c: CraneState, t: { x: number; z: number }): { dir: Dir; depth: Dir } | null {
  const dir = axis(c.x, c.v, t.x);
  const depth = axis(c.z, c.vz, t.z);
  if (dir === 0 && depth === 0 && c.v === 0 && c.vz === 0) return null;
  return { dir, depth };
}
