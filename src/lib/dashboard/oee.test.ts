import { describe, expect, it } from "vitest";
import { type HourStat, type ShiftRun, advanceShift, createShift } from "./shift";
import { computeOee, idealCycle } from "./oee";

const hour = (processed: number, missorted: number, incomingDefects: number): HourStat => ({
  processed,
  okBin: processed - incomingDefects,
  ngBin: incomingDefects,
  missorted,
  incomingDefects,
  chipped: Math.ceil(incomingDefects / 2),
  color: Math.floor(incomingDefects / 2),
});

/** 손계산용 가짜 근무: 8h, 점심 60분·걸림 30분·재보정 15분, 가동 22500초, 3000개 처리, 오분류 30, 입고 불량 510 */
const fake = {
  cfg: { seed: 1, recalEvery: 7200, linSpeed: 50 },
  length: 28800,
  stops: [
    { kind: "jam", start: 1000, end: 2800 },
    { kind: "lunch", start: 14400, end: 18000 },
    { kind: "recal", start: 18000, end: 18900 },
  ],
  runTime: 22500,
  stopped: { jam: 1800, lunch: 3600, recal: 900 },
  hours: [hour(1500, 10, 255), hour(1500, 20, 255)],
  factory: { stats: { processed: 3000, misjudged: 0, cycleTimes: [6.5, 6.7] } },
} as unknown as ShiftRun;

describe("computeOee — 정의대로", () => {
  const o = computeOee(fake, 5.6);

  it("계획 = 근무 − 점심, 가동률 = 가동 ÷ 계획", () => {
    expect(o.planned).toBe(25200);
    expect(o.downtime).toEqual({ jam: 1800, recal: 900 });
    expect(o.availability).toBeCloseTo(22500 / 25200, 12);
  });

  it("성능 = 이상 사이클 × 처리 ÷ 가동, 품질 = 바르게 분류 ÷ 처리, OEE = 곱", () => {
    expect(o.performance).toBeCloseTo((5.6 * 3000) / 22500, 12);
    expect(o.quality).toBeCloseTo(2970 / 3000, 12);
    expect(o.oee).toBeCloseTo(o.availability * o.performance * o.quality, 12);
    expect(o.good).toBe(2970);
    expect(o.incomingDefectRate).toBeCloseTo(510 / 3000, 12);
    expect(o.actualCycle).toBeCloseTo(6.6, 12);
  });

  it("손실은 큰 순, 손실 합 + 가치 있는 시간 = 계획 시간", () => {
    // 속도 손실 = (실제 사이클 − 이상) × 처리, 부품 대기 = 가동 − 실제 사이클 × 처리
    expect(o.losses.map((l) => l.kind)).toEqual(["speed", "wait", "jam", "recal", "quality"]);
    expect(o.losses[0].seconds).toBeCloseTo((6.6 - 5.6) * 3000, 9);
    expect(o.losses[1].seconds).toBeCloseTo(22500 - 6.6 * 3000, 9);
    const sum = o.losses.reduce((a, l) => a + l.seconds, 0) + 5.6 * o.good;
    expect(sum).toBeCloseTo(o.planned, 6);
    expect(o.diagnosis).toContain("속도");
  });

  it("처리 0개여도 숫자가 깨지지 않음 (품질 1, 성능 0)", () => {
    const empty = computeOee({ ...fake, hours: [hour(0, 0, 0)], factory: { stats: { processed: 0, misjudged: 0, cycleTimes: [] } } } as unknown as ShiftRun, 5.6);
    expect(empty.quality).toBe(1);
    expect(empty.performance).toBe(0);
    expect(empty.incomingDefectRate).toBe(0);
    expect(Number.isFinite(empty.oee)).toBe(true);
  });
});

describe("실제 근무 (짧게)", () => {
  it("이상 사이클은 직선 100% 사이클 (5~6.2초), 같은 시드는 같은 값", () => {
    const c = idealCycle(2026);
    expect(c).toBeGreaterThan(5);
    expect(c).toBeLessThan(6.2);
    expect(idealCycle(2026)).toBe(c);
  });

  // 테스트 하나 1초 미만 (CI 5초 제한 여유): 짧은 근무, 테스트마다 근무 두 번까지
  const run = (recalEvery: number | null, linSpeed: 50 | 100, hours: number) =>
    computeOee(advanceShift(createShift({ seed: 2026, recalEvery, linSpeed }, hours * 3600), 1e9), idealCycle(2026));

  it("재보정 안 함은 품질이 더 낮음 (2시간: 잡음이 오분류가 날 만큼 커지려면 1시간으론 부족)", () => {
    expect(run(null, 50, 2).quality).toBeLessThan(run(1800, 50, 2).quality);
  });

  it("직선 100% 근무도 성능 ≤ 1 이고 그때는 부품 대기가 속도 손실보다 큼", () => {
    const fast = run(1800, 100, 1);
    expect(fast.performance).toBeLessThanOrEqual(1);
    const loss = (k: string) => fast.losses.find((l) => l.kind === k)!.seconds;
    expect(loss("wait")).toBeGreaterThan(loss("speed"));
    expect(fast.diagnosis).not.toContain("직선 100%로 돌려");
  });
});
