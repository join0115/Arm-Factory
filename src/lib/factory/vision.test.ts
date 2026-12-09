import { describe, expect, it } from "vitest";
import { DEFAULT_LINE, type Part, generatePart } from "./line";
import { DEFAULT_CAMERA, IMAGE_SIZE, PART_PX, captureImage, hueDistance, inspect, segment } from "./vision";

const CLEAN = { ...DEFAULT_CAMERA, noise: 0, brightnessJitter: 0 };

function part(over: Partial<Part>): Part {
  return { id: 1, x: 0, defect: "none", hue: DEFAULT_LINE.hue, chip: null, ...over };
}

describe("captureImage — 가상 카메라 촬영", () => {
  it("32×32 RGB 이미지, 같은 난수 상태면 같은 이미지", () => {
    const a = captureImage(part({}), 99);
    const b = captureImage(part({}), 99);
    expect(a.image.width).toBe(IMAGE_SIZE);
    expect(a.image.height).toBe(IMAGE_SIZE);
    expect(a.image.data).toHaveLength(IMAGE_SIZE * IMAGE_SIZE * 3);
    expect(a.image.data).toEqual(b.image.data);
    expect(captureImage(part({}), 100).image.data).not.toEqual(a.image.data);
  });

  it("잡음이 있어도 픽셀 값은 0~255", () => {
    const { image } = captureImage(part({}), 5, { ...DEFAULT_CAMERA, noise: 60, brightnessJitter: 0.5 });
    for (const v of image.data) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(255);
      expect(Number.isInteger(v)).toBe(true);
    }
  });
});

describe("inspect — 이미지만 보고 판정", () => {
  it("깨끗한 정상 부품: 채움률 ≈ 1, 색상 ≈ 부품 색, 판정 정상", () => {
    const r = inspect(captureImage(part({ hue: 215 }), 1, CLEAN).image);
    expect(r.fill).toBeGreaterThan(0.99);
    expect(hueDistance(r.hue, 215)).toBeLessThan(1.5);
    expect(r.verdict).toBe("ok");
  });

  it("깨끗한 깨짐 부품: 채움률 ≈ 1 - size²/2 (삼각형만큼 빠짐), 판정 깨짐", () => {
    for (const corner of [0, 1, 2, 3] as const) {
      const size = 0.5;
      const r = inspect(captureImage(part({ defect: "chipped", chip: { corner, size } }), 1, CLEAN).image);
      expect(Math.abs(r.fill - (1 - (size * size) / 2))).toBeLessThan(0.03);
      expect(r.verdict).toBe("chipped");
    }
  });

  it("깨끗한 색 불량 부품 (+40°, -40°): 판정 색 불량", () => {
    for (const d of [40, -40]) {
      const r = inspect(captureImage(part({ defect: "color", hue: DEFAULT_LINE.hue + d }), 1, CLEAN).image);
      expect(r.verdict).toBe("color");
    }
  });

  it("조명이 어둡거나 밝아도(×0.8, ×1.2) 정상은 정상 — 색상은 밝기에 거의 안 변함", () => {
    for (const brightness of [0.8, 1.2]) {
      const r = inspect(captureImage(part({}), 1, { ...CLEAN, fixedBrightness: brightness }).image);
      expect(r.verdict).toBe("ok");
    }
  });

  it("부품에서 떨어진 배경에 튀는 픽셀(잡음)이 몇 개 있어도 판정이 흔들리지 않음 — 가장 큰 덩어리만 부품", () => {
    const { image } = captureImage(part({}), 1, CLEAN);
    for (const [x, y] of [[1, 1], [30, 2], [2, 29]]) {
      const i = (y * IMAGE_SIZE + x) * 3;
      image.data[i] = 250;
      image.data[i + 1] = 250;
      image.data[i + 2] = 250;
    }
    const r = inspect(image);
    expect(r.pixels).toBe(PART_PX * PART_PX);
    expect(r.fill).toBeGreaterThan(0.99);
    expect(r.verdict).toBe("ok");
  });

  it("부품 가장자리에 딱 붙은 잡음 픽셀이 있어도 감싸는 사각형이 늘어나지 않음 (실측 오판 사례)", () => {
    const { image } = captureImage(part({}), 1, CLEAN);
    // 측정에서 본 그대로: 아래쪽 가장자리 바로 밑(y=26)과 왼쪽 바로 옆(x=5)에 튀는 픽셀
    for (const [x, y] of [[10, 26], [11, 26], [5, 15]]) {
      const i = (y * IMAGE_SIZE + x) * 3;
      image.data[i] = 60;
      image.data[i + 1] = 140;
      image.data[i + 2] = 220;
    }
    const r = inspect(image);
    expect(r.fill).toBeGreaterThan(0.99);
    expect(r.verdict).toBe("ok");
  });

  // 측정(2000개): 잡음 10·20 → 100%, 25 → 99.35%, 30 → 73% (모두 '정상을 깨짐으로' 거부하는 쪽).
  // 목표는 기본 카메라(잡음 10)의 2.5배인 25 까지 99% 이상. 30 에서의 정확도 한계는 README 에 기록.
  function accuracy(noise: number, n = 1000) {
    let rng = 7;
    let correct = 0;
    let escaped = 0; // 불량인데 정상으로 통과 (가장 위험한 실수)
    for (let i = 0; i < n; i++) {
      const g = generatePart(rng, i, DEFAULT_LINE);
      const c = captureImage(g.part, g.rng, { ...DEFAULT_CAMERA, noise });
      rng = c.rng;
      const v = inspect(c.image).verdict;
      const truth = g.part.defect === "none" ? "ok" : g.part.defect;
      if (v === truth) correct++;
      if (truth !== "ok" && v === "ok") escaped++;
    }
    return { acc: correct / n, escaped };
  }

  it.each([20, 25])("잡음이 커져도(%i) 1000개 정확도 99% 이상 — 덩어리 분석·행열 투영·오츠 자동 기준값", (noise) => {
    expect(accuracy(noise).acc).toBeGreaterThanOrEqual(0.99);
  });

  it("잡음 30 에서 정확도는 떨어져도, 불량을 정상으로 통과시키는 일은 없음 (안전한 쪽으로만 틀림)", () => {
    expect(accuracy(30).escaped).toBe(0);
  });

  it("부품 픽셀 수는 부품 크기와 맞음 (정상 = 20×20)", () => {
    const r = inspect(captureImage(part({}), 1, CLEAN).image);
    expect(r.pixels).toBe(PART_PX * PART_PX);
  });

  it("잡음 속 1000개 정확도 95% 이상 (기본 카메라 설정, 정답은 채점에만 사용)", () => {
    let rng = 2026;
    let correct = 0;
    for (let i = 0; i < 1000; i++) {
      const g = generatePart(rng, i, DEFAULT_LINE);
      const c = captureImage(g.part, g.rng);
      rng = c.rng;
      const verdict = inspect(c.image).verdict;
      const truth = g.part.defect === "none" ? "ok" : g.part.defect;
      if (verdict === truth) correct++;
    }
    expect(correct / 1000).toBeGreaterThanOrEqual(0.95);
  });
});

describe("hueDistance — 색상 차이 (원형: 350°와 10°는 20° 차이)", () => {
  it("짧은 쪽 각도", () => {
    expect(hueDistance(350, 10)).toBe(20);
    expect(hueDistance(10, 350)).toBe(20);
    expect(hueDistance(100, 280)).toBe(180);
    expect(hueDistance(212, 212)).toBe(0);
  });
});

describe("segment — 배경·기준값·덩어리·경계 (공장과 인형 카메라가 같이 씀)", () => {
  it("잡음 0 정상 부품 → 경계 20×20, 덩어리 400픽셀, 평균색은 부품색", () => {
    const { image } = captureImage(part({}), 1, CLEAN);
    const s = segment(image, 60)!;
    expect(s.maxX - s.minX + 1).toBe(PART_PX);
    expect(s.maxY - s.minY + 1).toBe(PART_PX);
    expect(s.count).toBe(PART_PX * PART_PX);
    expect(s.blob.filter(Boolean)).toHaveLength(PART_PX * PART_PX);
    expect(s.meanRgb.every((v) => v >= 0 && v <= 255)).toBe(true);
  });

  it("전부 배경색(부품 없음) → null", () => {
    const data = new Array(IMAGE_SIZE * IMAGE_SIZE * 3).fill(60);
    expect(segment({ width: IMAGE_SIZE, height: IMAGE_SIZE, data }, 60)).toBeNull();
  });

  it("최소 기준값이 적용됨: 배경과 차이가 기준보다 작은 물체는 안 보임", () => {
    const { image } = captureImage(part({}), 1, CLEAN);
    expect(segment(image, 60)).not.toBeNull();
    expect(segment(image, 400)).toBeNull(); // 색 거리 최대 ≈ 441 → 깨끗한 부품도 400 은 못 넘음
  });

  it("나누기 전과 결과가 한 픽셀도 다르지 않음: 잡음 0·10·20·30 부품 300개 검사 결과 지문", () => {
    // 지문 = 판정·채움률·색상·픽셀 수·윤곽을 섞은 해시. 분리 전 코드로 기록한 값
    let h = 2166136261;
    const mix = (v: number) => {
      h = Math.imul(h ^ (v >>> 0), 16777619) >>> 0;
    };
    let rng = 12345;
    for (const noise of [0, 10, 20, 30]) {
      for (let i = 0; i < 75; i++) {
        const g = generatePart(rng, i, DEFAULT_LINE);
        const shot = captureImage(g.part, g.rng, { ...DEFAULT_CAMERA, noise });
        rng = shot.rng;
        const r = inspect(shot.image);
        mix(["ok", "chipped", "color"].indexOf(r.verdict));
        mix(Math.round(r.fill * 1e9));
        mix(Math.round(r.hue * 1e6));
        mix(r.pixels);
        r.mask.forEach((m, k) => m && mix(k));
      }
    }
    expect(h).toBe(2099357349);
  });
});
