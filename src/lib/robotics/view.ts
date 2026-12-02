/**
 * 월드 좌표(m, y 위쪽) ↔ 화면 좌표(px, y 아래쪽) 변환
 * Canvas 는 y 가 아래로 증가하므로 y 를 뒤집는다.
 */
import type { Vec2 } from "./kinematics";

export interface View {
  scale: number; // 1m 당 픽셀
  origin: Vec2; // 월드 (0, 0) 이 그려질 화면 위치 (px)
}

/** 보여줄 월드 영역(m)이 화면(px) 안에 여백을 두고 꽉 차도록 View 를 만든다 */
export function fitView(
  width: number,
  height: number,
  world: { minX: number; maxX: number; minY: number; maxY: number },
  margin = 24,
): View {
  const scale = Math.min(
    (width - 2 * margin) / (world.maxX - world.minX),
    (height - 2 * margin) / (world.maxY - world.minY),
  );
  // 월드 영역의 가운데가 화면 가운데에 오도록
  const cx = (world.minX + world.maxX) / 2;
  const cy = (world.minY + world.maxY) / 2;
  return { scale, origin: { x: width / 2 - cx * scale, y: height / 2 + cy * scale } };
}

export function worldToScreen(view: View, p: Vec2): Vec2 {
  return { x: view.origin.x + p.x * view.scale, y: view.origin.y - p.y * view.scale };
}

export function screenToWorld(view: View, p: Vec2): Vec2 {
  return { x: (p.x - view.origin.x) / view.scale, y: (view.origin.y - p.y) / view.scale };
}
