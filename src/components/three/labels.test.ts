import { describe, expect, it } from "vitest";
import { isGrab, toScreen } from "./labels";

describe("표지판: 3D 위치(정규화 좌표) → 화면 px", () => {
  it("가운데", () => expect(toScreen({ x: 0, y: 0, z: 0.5 }, 800, 600)).toEqual({ left: 400, top: 300, visible: true }));
  it("왼쪽 위", () => expect(toScreen({ x: -1, y: 1, z: 0.5 }, 800, 600)).toEqual({ left: 0, top: 0, visible: true }));
  it("오른쪽 아래", () => expect(toScreen({ x: 1, y: -1, z: 0.2 }, 800, 600)).toEqual({ left: 800, top: 600, visible: true }));
  it("카메라 뒤(z > 1)는 숨김", () => expect(toScreen({ x: 0, y: 0, z: 1.2 }, 800, 600).visible).toBe(false));
  it("화면 밖 멀리(|x| > 1.2)는 숨김", () => expect(toScreen({ x: 1.5, y: 0, z: 0.5 }, 800, 600).visible).toBe(false));
});

describe("끌기 손잡이: 누른 곳이 손잡이(화면 위치)에서 24px 안인지", () => {
  const tip = { left: 100, top: 200, visible: true };
  it("바로 위·24px 경계 안 → 잡음", () => {
    expect(isGrab({ x: 100, y: 200 }, tip)).toBe(true);
    expect(isGrab({ x: 124, y: 200 }, tip)).toBe(true);
    expect(isGrab({ x: 116, y: 216 }, tip)).toBe(true); // 대각선 약 22.6px
  });
  it("24px 밖 → 안 잡음 (화면 회전으로 넘어감)", () => {
    expect(isGrab({ x: 125, y: 200 }, tip)).toBe(false);
    expect(isGrab({ x: 118, y: 218 }, tip)).toBe(false);
  });
  it("손잡이가 화면 밖·카메라 뒤면 안 잡음", () => expect(isGrab({ x: 100, y: 200 }, { ...tip, visible: false })).toBe(false));
});
