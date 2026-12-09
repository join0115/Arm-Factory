import { describe, expect, it } from "vitest";
import { toScreen } from "./labels";

describe("표지판: 3D 위치(정규화 좌표) → 화면 px", () => {
  it("가운데", () => expect(toScreen({ x: 0, y: 0, z: 0.5 }, 800, 600)).toEqual({ left: 400, top: 300, visible: true }));
  it("왼쪽 위", () => expect(toScreen({ x: -1, y: 1, z: 0.5 }, 800, 600)).toEqual({ left: 0, top: 0, visible: true }));
  it("오른쪽 아래", () => expect(toScreen({ x: 1, y: -1, z: 0.2 }, 800, 600)).toEqual({ left: 800, top: 600, visible: true }));
  it("카메라 뒤(z > 1)는 숨김", () => expect(toScreen({ x: 0, y: 0, z: 1.2 }, 800, 600).visible).toBe(false));
  it("화면 밖 멀리(|x| > 1.2)는 숨김", () => expect(toScreen({ x: 1.5, y: 0, z: 0.5 }, 800, 600).visible).toBe(false));
});
