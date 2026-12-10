import { describe, expect, it } from "vitest";
import { advanceShift, createShift } from "./shift";
import { idealCycle } from "./oee";
import { type RunnerState, IDLE, SLICE, progress, runSlice, startRun, summarize, tick } from "./runner";

const LEN = 3600;
const cfg = { seed: 2026, recalEvery: 1800, linSpeed: 50 } as const;

/** 부를 때마다 ms 만큼 흐르는 가짜 시계 */
const fakeClock = (ms: number) => {
  let t = 0;
  return () => (t += ms);
};

describe("runSlice — 화면이 얼지 않게 조금씩 계산", () => {
  it("예산을 다 쓰면 멈춤: 한 조각마다 시계가 10ms 흐르면 예산 30ms → 조각 3개", () => {
    const r = runSlice(createShift(cfg, LEN), 30, fakeClock(10));
    expect(r.clock).toBeCloseTo(3 * SLICE, 6);
  });

  it("예산이 0 이어도 최소 한 조각은 진행 (멈춰 버리지 않게)", () => {
    const r = runSlice(createShift(cfg, LEN), 0, fakeClock(10));
    expect(r.clock).toBeCloseTo(SLICE, 6);
  });

  it("여러 번 나눠 계산 = 한 번에 계산, 끝나면 더 진행하지 않음", () => {
    let a = createShift(cfg, LEN);
    let calls = 0;
    while (progress(a) < 1) {
      a = runSlice(a, 25, fakeClock(10));
      calls++;
    }
    const b = advanceShift(createShift(cfg, LEN), 1e9);
    expect(calls).toBeGreaterThan(1);
    expect(a.factory.stats).toEqual(b.factory.stats);
    expect(a.minutes).toEqual(b.minutes);
    expect(runSlice(a, 30, fakeClock(10))).toBe(a);
  });

  it("progress: 0 에서 1", () => {
    const r = createShift(cfg, LEN);
    expect(progress(r)).toBe(0);
    expect(progress(advanceShift(r, LEN / 2))).toBeCloseTo(0.5, 6);
    expect(progress(advanceShift(r, 1e9))).toBe(1);
  });
});

describe("startRun · tick — 다시 돌리기 (실행 번호)", () => {
  const ideal = 5.5;
  const finish = (s: RunnerState) => {
    for (let i = 0; i < 1000 && !s.result; i++) s = tick(s, s.id, 1e9, fakeClock(1));
    return s;
  };

  it("시작하면 번호가 올라가고, 끝까지 계산하면 결과(OEE)와 마지막 근무가 남음", () => {
    let s = startRun(IDLE, cfg, LEN, ideal);
    expect(s.id).toBe(1);
    expect(s.result).toBeNull();
    s = finish(s);
    expect(s.result!.idealCycle).toBe(ideal);
    expect(s.finalRun!.clock).toBeCloseTo(LEN, 6);
    expect(s.run).toBeNull();
  });

  it("계산 도중 다시 돌리면 앞 실행은 버려짐: 옛 번호의 tick 은 아무것도 바꾸지 않음", () => {
    const a = tick(startRun(IDLE, cfg, LEN, ideal), 1, 20, fakeClock(10));
    const b = startRun(a, { ...cfg, linSpeed: 100 }, LEN, ideal);
    expect(b.id).toBe(2);
    expect(b.run!.clock).toBe(0);
    expect(tick(b, 1, 1e9, fakeClock(1))).toBe(b);
    expect(finish(b).result!.processed).toBeGreaterThan(0);
  });

  it("새로 돌리면 직전 결과가 previous 로 옮겨져 비교할 수 있음", () => {
    const first = finish(startRun(IDLE, cfg, LEN, ideal));
    const second = startRun(first, { ...cfg, linSpeed: 100 }, LEN, ideal);
    expect(second.previous).toBe(first.result);
    expect(second.result).toBeNull();
    expect(finish(second).previous).toBe(first.result);
  });

  it("이상 사이클도 조각으로 계산 (첫 화면이 얼지 않게): 처음 tick 은 이상 사이클만 조금, 근무 시계는 0", () => {
    let s = startRun(IDLE, { ...cfg, seed: 777 }, LEN);
    s = tick(s, s.id, 0, fakeClock(10));
    expect(typeof s.ideal).not.toBe("number");
    expect(s.run!.clock).toBe(0);
    s = finish(s);
    expect(s.result!.idealCycle).toBe(idealCycle(777));
  });
});

describe("summarize — 작업 공간(Web Worker)이 화면에 보내는 요약", () => {
  it("그래프에 필요한 것만 (공장 상태 없음), 메시지로 복사해도 같음", () => {
    const run = advanceShift(createShift(cfg, LEN), 1e9);
    const sum = summarize(run);
    expect(Object.keys(sum).sort()).toEqual(["hours", "length", "minutes", "stops"]);
    expect(sum.minutes).toEqual(run.minutes);
    expect(structuredClone(sum)).toEqual(sum);
  });
});
