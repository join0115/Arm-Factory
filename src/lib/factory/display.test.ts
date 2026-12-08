import { describe, expect, it } from "vitest";
import { DEFAULT_LINE, type Part } from "./line";
import { IMAGE_SIZE, PART_PX, captureImage, inspect, DEFAULT_CAMERA } from "./vision";
import { PHASES, maskOutline, phaseIndex } from "./display";

const W = 4;
const grid = (rows: string[]) => rows.join("").split("").map((c) => c === "#");

describe("maskOutline — 부품으로 본 픽셀 덩어리의 테두리 선분", () => {
  it("픽셀 하나 → 네 변", () => {
    const segs = maskOutline(grid(["....", ".#..", "....", "...."]), W, W);
    expect(segs).toHaveLength(4);
    expect(segs).toContainEqual([1, 1, 2, 1]); // 위
    expect(segs).toContainEqual([1, 2, 2, 2]); // 아래
    expect(segs).toContainEqual([1, 1, 1, 2]); // 왼쪽
    expect(segs).toContainEqual([2, 1, 2, 2]); // 오른쪽
  });

  it("붙어 있는 픽셀 사이에는 선이 없음 (2×2 → 둘레 8변)", () => {
    expect(maskOutline(grid(["....", ".##.", ".##.", "...."]), W, W)).toHaveLength(8);
  });

  it("이미지 가장자리에 닿아도 테두리를 그림", () => {
    expect(maskOutline(grid(["#...", "....", "....", "...."]), W, W)).toHaveLength(4);
  });

  it("오른쪽 끝 픽셀과 다음 줄 왼쪽 끝 픽셀은 이웃이 아님 (줄이 넘어가며 이어 붙지 않음)", () => {
    expect(maskOutline(grid(["...#", "#...", "....", "...."]), W, W)).toHaveLength(8);
  });

  it("빈 마스크 → 선 없음", () => {
    expect(maskOutline(new Array(16).fill(false), W, W)).toEqual([]);
  });

  it("정상 부품(20×20) 검사 결과 → 둘레 80변", () => {
    const part: Part = { id: 1, x: 0, defect: "none", hue: DEFAULT_LINE.hue, chip: null };
    const { image } = captureImage(part, 1, { ...DEFAULT_CAMERA, noise: 0, brightnessJitter: 0 });
    expect(maskOutline(inspect(image).mask, IMAGE_SIZE, IMAGE_SIZE)).toHaveLength(4 * PART_PX);
  });
});

describe("상태 머신 단계 표시", () => {
  it("8단계, 상태 머신과 같은 순서, 모두 한국어 이름·설명", () => {
    expect(PHASES.map((p) => p.id)).toEqual(["wait", "approach", "descend", "grip", "lift", "move", "release", "return"]);
    for (const p of PHASES) {
      expect(p.label.length).toBeGreaterThan(0);
      expect(p.desc.length).toBeGreaterThan(0);
    }
  });

  it("phaseIndex: 단계 id → 순서 번호", () => {
    expect(phaseIndex("wait")).toBe(0);
    expect(phaseIndex("return")).toBe(7);
  });
});
