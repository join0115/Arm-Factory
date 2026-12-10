import { describe, expect, it } from "vitest";
import { type ShiftConfig } from "./stops";
import { NOISE, advanceShift, createShift, missorted, noiseAt, shiftDone } from "./shift";

// 테스트 하나 1초 미만: 2시간 근무, 재보정 30분마다 (0.5h·1h·1.5h, 각 5분)
const LEN = 2 * 3600;
const cfg: ShiftConfig = { seed: 2026, recalEvery: 1800, linSpeed: 50 };

describe("교대 근무 실행기", () => {
  it("정지(재보정) 중에는 공장이 멈추고 시계만 흐름", () => {
    let r = createShift(cfg, LEN);
    const recal = r.stops.find((s) => s.kind === "recal")!;
    r = advanceShift(r, recal.start + 1);
    const t = r.factory.time;
    r = advanceShift(r, 120);
    expect(r.factory.time).toBe(t);
    expect(r.clock).toBeCloseTo(recal.start + 121, 6);
  });

  it("1초씩 나눠 진행 = 한 번에 진행 (같은 처리 수, 같은 시계)", () => {
    let a = createShift(cfg, LEN);
    for (let i = 0; i < 600; i++) a = advanceShift(a, 1);
    const b = advanceShift(createShift(cfg, LEN), 600);
    expect(a.clock).toBeCloseTo(b.clock, 9);
    expect(a.factory.stats).toEqual(b.factory.stats);
    expect(a.minutes).toEqual(b.minutes);
  });

  it("끝까지: 분 기록 = 근무 분, 재보정 분 = 15칸, 가동 시간 = 근무 − 정지 합계, 시간대 합 = 처리 수", () => {
    const r = advanceShift(createShift(cfg, LEN), 1e9);
    expect(shiftDone(r)).toBe(true);
    expect(r.clock).toBeCloseTo(LEN, 6);
    expect(r.minutes).toHaveLength(LEN / 60);
    expect(r.minutes.filter((m) => m === "recal")).toHaveLength(15);
    const stopped = r.stops.reduce((a, s) => a + s.end - s.start, 0);
    expect(Math.abs(r.runTime - (LEN - stopped))).toBeLessThan(1);
    expect(r.hours).toHaveLength(2);
    expect(r.hours.reduce((a, h) => a + h.processed, 0)).toBe(r.factory.stats.processed);
    expect(r.hours.reduce((a, h) => a + h.okBin + h.ngBin, 0)).toBe(r.factory.stats.processed);
    expect(r.hours.reduce((a, h) => a + h.missorted, 0)).toBe([...r.factory.bins.ok, ...r.factory.bins.ng].filter(missorted).length);
  });

  it("카메라 잡음: 10 + 시간당 10, 상한 60", () => {
    expect(noiseAt(0)).toBe(NOISE.base);
    expect(noiseAt(3 * 3600)).toBeCloseTo(40, 9);
    expect(noiseAt(100 * 3600)).toBe(NOISE.max);
  });

  it("재보정 안 하면 잡음이 커지고, 재보정하면 10 으로 돌아옴", () => {
    const none = advanceShift(createShift({ ...cfg, recalEvery: null }, LEN), 1500);
    expect(none.factory.camera.noise).toBeGreaterThan(12);
    let r = createShift(cfg, LEN);
    const recal = r.stops.find((s) => s.kind === "recal")!;
    r = advanceShift(r, recal.end + 30);
    expect(r.factory.camera.noise).toBeLessThan(NOISE.base + 0.5);
  });

  it("missorted: 상자 기준 (정상인데 불량 상자, 불량인데 정상 상자)만 — 불량 종류만 틀린 것은 아님", () => {
    const part = (defect: "none" | "chipped" | "color") => ({ id: 1, x: 0, defect, hue: 0, fill: 1 }) as never;
    expect(missorted({ part: part("none"), verdict: "ok" } as never)).toBe(false);
    expect(missorted({ part: part("none"), verdict: "chipped" } as never)).toBe(true);
    expect(missorted({ part: part("color"), verdict: "ok" } as never)).toBe(true);
    expect(missorted({ part: part("color"), verdict: "chipped" } as never)).toBe(false);
  });

  it("입고 불량을 종류별로 셈: 깨짐 + 색 = 입고 불량, 둘 다 나옴", () => {
    const r = advanceShift(createShift(cfg, LEN), 1e9);
    const sum = (k: "chipped" | "color" | "incomingDefects") => r.hours.reduce((a, h) => a + h[k], 0);
    expect(sum("chipped") + sum("color")).toBe(sum("incomingDefects"));
    expect(sum("chipped")).toBeGreaterThan(0);
    expect(sum("color")).toBeGreaterThan(0);
  });
});
