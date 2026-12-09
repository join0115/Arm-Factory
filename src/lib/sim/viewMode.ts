/**
 * 시뮬레이터 화면 공용 규칙 (순수 로직): 3D/2D 보기 선택 저장값 검증, 탭 키보드 이동
 */
export type ViewMode = "3d" | "2d";

export const VIEW_KEY = "arm-factory:view:v1";

/** 저장값 → 보기. 없거나 모르는 값이면 처음 보기인 3D */
export function parseViewMode(raw: string | null): ViewMode {
  return raw === "2d" ? "2d" : "3d";
}

/** 탭 목록에서 키에 따라 옮겨 갈 탭 (←→ 순환, Home/End). 다른 키는 그대로 */
export function nextTab(ids: string[], current: string, key: string): string {
  if (ids.length === 0) return current;
  const i = ids.indexOf(current);
  switch (key) {
    case "ArrowRight":
      return ids[(i + 1) % ids.length];
    case "ArrowLeft":
      return ids[(i <= 0 ? ids.length : i) - 1];
    case "Home":
      return ids[0];
    case "End":
      return ids[ids.length - 1];
    default:
      return current;
  }
}
