/**
 * 3D 화면에서 팔 끝 끌기: 마우스 광선(카메라 → 화면 점)이 팔이 움직이는 평면(z = 0)과 만나는 점.
 *   그 점을 지금의 2D 끌기 계산(planDrag)에 그대로 넘긴다.
 */
type V3 = [number, number, number];

const PARALLEL_EPS = 1e-6;

export function rayToPlaneZ0(origin: V3, dir: V3): { x: number; y: number } | null {
  if (Math.abs(dir[2]) < PARALLEL_EPS) return null; // 평면과 평행: 만나지 않거나 아주 멀리서 만남
  const t = -origin[2] / dir[2];
  if (t <= 0) return null; // 카메라 뒤쪽
  return { x: origin[0] + t * dir[0], y: origin[1] + t * dir[1] };
}
