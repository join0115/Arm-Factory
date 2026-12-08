import { describe, expect, it } from "vitest";
import { DEFAULT_LINE, type Part } from "./line";
import { IMAGE_SIZE, PART_PX, captureImage, inspect, DEFAULT_CAMERA } from "./vision";
import { PHASES, maskOutline, phaseIndex, summarize } from "./display";
import { type FactoryState, createFactory, setCameraNoise, stepFactory } from "./factory";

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

describe("summarize — 집계 카드 숫자", () => {
  const run = (s: FactoryState, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) s = stepFactory(s, 1 / 60);
    return s;
  };

  it("시작 전: 모두 0, 평균 사이클·정확도는 아직 없음(null)", () => {
    const m = summarize(createFactory(1));
    expect(m).toMatchObject({ processed: 0, ok: 0, ng: 0, misjudged: 0, falseReject: 0, escaped: 0, waiting: 0 });
    expect(m.accuracy).toBeNull();
    expect(m.avgCycle).toBeNull();
    expect(m.perMinute).toBe(0);
    expect(m.bottleneck).toBe(false);
  });

  it("4분 가동(기본 카메라): 처리 = 정상 + 불량, 정확도 100%, 분당 처리량 = 처리 / 분", () => {
    const s = run(createFactory(6), 240);
    const m = summarize(s);
    expect(m.processed).toBe(m.ok + m.ng);
    expect(m.processed).toBe(s.stats.processed);
    expect(m.accuracy).toBe(1);
    expect(m.perMinute).toBeCloseTo(m.processed / (s.time / 60), 9);
    expect(m.avgCycle).toBeCloseTo(s.stats.cycleTimes.reduce((a, b) => a + b, 0) / s.stats.cycleTimes.length, 9);
    expect(m.waiting).toBe(s.line.parts.length);
  });

  it("로봇 사이클이 투입 간격보다 길면 병목 (지금 라인: 약 7.9초 > 2.5초)", () => {
    const m = summarize(run(createFactory(6), 60));
    expect(m.avgCycle!).toBeGreaterThan(m.spawnInterval);
    expect(m.bottleneck).toBe(true);
  });

  it("오판 = 정상품 거부 + 불량품 통과, 정확도 = 1 - 오판 / 처리", () => {
    const s = run(createFactory(7, { ...DEFAULT_CAMERA, noise: 30 }), 240);
    const m = summarize(s);
    const all = [...s.bins.ok, ...s.bins.ng];
    expect(m.falseReject).toBe(all.filter((b) => b.part.defect === "none" && b.verdict !== "ok").length);
    expect(m.escaped).toBe(all.filter((b) => b.part.defect !== "none" && b.verdict === "ok").length);
    expect(m.misjudged).toBe(s.stats.misjudged);
    expect(m.misjudged).toBeGreaterThan(0);
    expect(m.accuracy).toBeCloseTo(1 - m.misjudged / m.processed, 9);
  });
});

describe("setCameraNoise — 잡음 바꾸기", () => {
  it("카메라 설정만 바뀌고 이미 검사한 결과·나머지 상태는 그대로", () => {
    let s = createFactory(3);
    for (let t = 0; t < 20; t += 1 / 60) s = stepFactory(s, 1 / 60);
    const n = setCameraNoise(s, 30);
    expect(n.camera.noise).toBe(30);
    expect(s.camera.noise).toBe(10); // 원본은 안 바뀜
    expect(DEFAULT_CAMERA.noise).toBe(10); // 기본 설정도 안 바뀜 (상태가 기본 설정 객체를 같이 쓰면 함께 망가짐)
    expect(n.inspections).toBe(s.inspections);
    expect(n.cell).toBe(s.cell);
    expect(n.line).toBe(s.line);
  });

  it("다음 촬영부터 적용: 잡음을 올리면 이후 오판이 생김", () => {
    let s = setCameraNoise(createFactory(7), 30);
    for (let t = 0; t < 240; t += 1 / 60) s = stepFactory(s, 1 / 60);
    expect(s.stats.misjudged).toBeGreaterThan(0);
  });
});
