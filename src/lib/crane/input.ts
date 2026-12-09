/**
 * 크레인 조작 입력 (화면과 무관한 순수 함수, /crane·/line 이 같이 씀)
 *   ← → 좌우, ↑ 안쪽(-z), ↓ 앞쪽(+z). 화면 버튼은 그 축에서 키보다 우선.
 * + 2D 보기의 "위에서 본 지도" 좌표 변환
 */
import { type CraneConfig, DEFAULT_CRANE } from "./crane";

export type Dir = -1 | 0 | 1;

export interface HeldKeys {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  button: { dir: Dir; depth: Dir };
}

export const NO_KEYS: HeldKeys = { left: false, right: false, up: false, down: false, button: { dir: 0, depth: 0 } };

const pair = (neg: boolean, pos: boolean): Dir => (neg === pos ? 0 : neg ? -1 : 1);

export function keysToInput(k: HeldKeys): { dir: Dir; depth: Dir } {
  return {
    dir: k.button.dir || pair(k.left, k.right),
    depth: k.button.depth || pair(k.up, k.down),
  };
}

/** 지도에 보이는 범위: 출구 위(레일 왼쪽 끝)부터 더미 오른쪽 끝까지, 앞뒤 전체 */
export function pitMapRange(cfg: CraneConfig = DEFAULT_CRANE) {
  return { x0: cfg.railMin - cfg.exitW / 2 - 0.01, x1: cfg.pitMax + 0.01, z0: -cfg.pitHalfDepth, z1: cfg.pitHalfDepth };
}

/** 월드 (x, z) → 지도 안 화면 좌표. 앞쪽(+z)이 아래 */
export function pitMapPoint(rect: { x: number; y: number; w: number; h: number }, x: number, z: number, cfg: CraneConfig = DEFAULT_CRANE) {
  const r = pitMapRange(cfg);
  return { x: rect.x + ((x - r.x0) / (r.x1 - r.x0)) * rect.w, y: rect.y + ((z - r.z0) / (r.z1 - r.z0)) * rect.h };
}

/** 키를 누른 곳이 글자 입력 칸이거나 탭 버튼이면 크레인 조작 키를 무시 (탭은 ← → 로 탭을 옮김) */
export function ignoreGameKeys(target: { tagName?: string; getAttribute?: (name: string) => string | null } | null): boolean {
  if (!target) return false;
  const tag = target.tagName ?? "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.getAttribute?.("role") === "tab";
}
