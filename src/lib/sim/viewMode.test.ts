import { describe, expect, it } from "vitest";
import { VIEW_KEY, nextTab, parseViewMode } from "./viewMode";

describe("보기 선택 (3D / 2D)", () => {
  it("저장 키", () => expect(VIEW_KEY).toBe("arm-factory:view:v1"));
  it("없으면 3D", () => expect(parseViewMode(null)).toBe("3d"));
  it("2d 는 2D", () => expect(parseViewMode("2d")).toBe("2d"));
  it("3d 는 3D", () => expect(parseViewMode("3d")).toBe("3d"));
  it("깨진 값은 3D (대소문자 다름 포함)", () => {
    expect(parseViewMode("3D")).toBe("3d");
    expect(parseViewMode("2D")).toBe("3d");
    expect(parseViewMode("{}")).toBe("3d");
    expect(parseViewMode("")).toBe("3d");
  });
});

describe("탭 키보드 이동", () => {
  const ids = ["a", "b", "c"];
  it("오른쪽 화살표: 다음, 끝에서 처음으로", () => {
    expect(nextTab(ids, "a", "ArrowRight")).toBe("b");
    expect(nextTab(ids, "c", "ArrowRight")).toBe("a");
  });
  it("왼쪽 화살표: 이전, 처음에서 끝으로", () => {
    expect(nextTab(ids, "b", "ArrowLeft")).toBe("a");
    expect(nextTab(ids, "a", "ArrowLeft")).toBe("c");
  });
  it("Home / End", () => {
    expect(nextTab(ids, "b", "Home")).toBe("a");
    expect(nextTab(ids, "b", "End")).toBe("c");
  });
  it("다른 키는 그대로", () => expect(nextTab(ids, "b", "x")).toBe("b"));
  it("모르는 현재 탭이면 오른쪽 화살표는 처음 탭", () => expect(nextTab(ids, "zz", "ArrowRight")).toBe("a"));
});
