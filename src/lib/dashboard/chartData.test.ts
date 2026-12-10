import { beforeAll, describe, expect, it } from "vitest";
import { defectMix, hourlyBars, niceTicks, timelineSegments, waterfall } from "./chartData";
import { type Oee, computeOee, idealCycle } from "./oee";
import { summarize } from "./runner";
import { type ShiftRun, advanceShift, createShift } from "./shift";
import { type ShiftConfig } from "./stops";

// 테스트 하나 1초 미만: 2시간 근무 한 번만 계산해서 같이 씀
const LEN = 2 * 3600;
const cfg: ShiftConfig = { seed: 2026, recalEvery: 1800, linSpeed: 50 };
let run: ShiftRun;
let o: Oee;
beforeAll(() => {
  run = advanceShift(createShift(cfg, LEN), 1e9);
  o = computeOee(run, idealCycle(cfg.seed));
});

describe("timelineSegments — 시간 흐름 막대", () => {
  it("같은 상태는 이어 붙임: 빈틈 없이 0분 → 근무 끝, 이웃은 서로 다른 상태", () => {
    const segs = timelineSegments(run.minutes);
    expect(segs[0].from).toBe(0);
    expect(segs.at(-1)!.to).toBe(LEN / 60);
    let firstBad = "";
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].to <= segs[i].from) firstBad ||= `빈 조각 ${i}`;
      if (i > 0 && segs[i].from !== segs[i - 1].to) firstBad ||= `빈틈 ${i}`;
      if (i > 0 && segs[i].state === segs[i - 1].state) firstBad ||= `안 붙임 ${i}`;
      for (let m = segs[i].from; m < segs[i].to; m++) if (run.minutes[m] !== segs[i].state) firstBad ||= `상태 다름 ${m}분`;
    }
    expect(firstBad).toBe("");
    expect(segs.filter((s) => s.state === "recal")).toHaveLength(3); // 30분마다: 0.5h·1h·1.5h
  });

  it("빈 기록이면 빈 목록", () => {
    expect(timelineSegments([])).toEqual([]);
  });
});

describe("waterfall — 손실 폭포", () => {
  it("근무 → 점심 → 걸림 → 재보정 → 속도 → 부품 대기 → 품질 → 가치 있는 시간, 근무 − 손실 합 = 가치 있는 시간", () => {
    const w = waterfall(o);
    expect(w.map((x) => x.kind)).toEqual(["total", "loss", "loss", "loss", "loss", "loss", "loss", "result"]);
    expect(w[0].seconds).toBe(LEN);
    const lost = w.filter((x) => x.kind === "loss").reduce((a, x) => a + x.seconds, 0);
    expect(w[0].seconds - lost).toBeCloseTo(w.at(-1)!.seconds, 6);
    expect(w.at(-1)!.seconds).toBeCloseTo(o.idealCycle * o.good, 6);
    expect(w.every((x) => x.seconds >= 0)).toBe(true);
  });
});

describe("hourlyBars · defectMix — 요약(ShiftSummary)으로 그림", () => {
  it("시간대별: 바른 분류 + 오분류 = 처리 수, 합 = 상자에 들어간 부품 수", () => {
    const bars = hourlyBars(summarize(run));
    expect(bars.map((b) => b.hour)).toEqual([0, 1]);
    const total = bars.reduce((a, b) => a + b.good + b.missorted, 0);
    expect(total).toBe(run.factory.bins.ok.length + run.factory.bins.ng.length);
    expect(bars.reduce((a, b) => a + b.missorted, 0)).toBe(o.missorted);
  });

  it("입고 불량 종류: 깨짐·색 순서, 합 = 입고 불량 수", () => {
    const mix = defectMix(summarize(run));
    expect(mix.map((m) => m.kind)).toEqual(["chipped", "color"]);
    expect(mix[0].count + mix[1].count).toBe(run.hours.reduce((a, h) => a + h.incomingDefects, 0));
  });
});

describe("niceTicks — 축 눈금은 깔끔한 숫자", () => {
  it("0부터 최댓값을 덮는, 원하는 칸 수에 가장 가까운 1·2·5 단위", () => {
    expect(niceTicks(37)).toEqual([0, 10, 20, 30, 40]);
    expect(niceTicks(480)).toEqual([0, 100, 200, 300, 400, 500]);
    expect(niceTicks(900, 2)).toEqual([0, 500, 1000]);
    expect(niceTicks(900, 3)).toEqual([0, 200, 400, 600, 800, 1000]);
    expect(niceTicks(0)).toEqual([0, 1]);
  });
});
