/**
 * 3D 표지판: 카메라로 투영한 정규화 좌표(-1~1, z: 0~1 이 카메라 앞) → 화면 px
 * 카메라 뒤이거나 화면 밖으로 멀리 나간 표지판은 숨김
 */
export function toScreen(ndc: { x: number; y: number; z: number }, w: number, h: number) {
  const visible = ndc.z < 1 && Math.abs(ndc.x) <= 1.2 && Math.abs(ndc.y) <= 1.2;
  return { left: ((ndc.x + 1) / 2) * w, top: ((1 - ndc.y) / 2) * h, visible };
}

export const GRAB_RADIUS_PX = 24;

/** 누른 곳(px)이 손잡이 화면 위치에서 radius px 안인지 (손잡이가 안 보이면 false) */
export function isGrab(pointer: { x: number; y: number }, handle: { left: number; top: number; visible: boolean }, radius = GRAB_RADIUS_PX) {
  return handle.visible && Math.hypot(pointer.x - handle.left, pointer.y - handle.top) <= radius;
}
