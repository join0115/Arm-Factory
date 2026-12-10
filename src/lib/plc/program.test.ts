import { describe, expect, it } from "vitest";
import { createFactory, stepFactory } from "../factory/factory";
import { contactsOf } from "./scan";
import { actualOutputs, readInputs, sensingView } from "./factoryIo";
import { FACTORY_PROGRAM, IO_TABLE } from "./program";
import { type Bits, EMPTY_MEMORY, type PlcMemory, scan } from "./scan";

const DT = 1 / 60;

/** 입력 목록을 dt 마다 차례로 스캔 */
function runInputs(seq: Bits[], dt: number, mem: PlcMemory = EMPTY_MEMORY) {
  let m = mem;
  for (const i of seq) m = scan(FACTORY_PROGRAM, i, m, dt).memory;
  return m;
}
const repeat = (i: Bits, n: number) => Array.from({ length: n }, () => i);
/** 운전 중, 부품 없음 */
const running = runInputs([{ X5: true }, {}], DT);

describe("공장 래더 — 매 순간 공장 동작과 일치 (섀도 운전)", () => {
  it("10분 동안 매 걸음: 벨트 = Y0, 로봇 집기 시작 = Y1, 들고 있을 때 목적지 = Y2/Y3, 알람 Y4 꺼짐", () => {
    let fs = createFactory(2026);
    let mem = EMPTY_MEMORY;
    let firstBad = "";
    const steps = 10 * 60 * 60;
    for (let k = 0; k < steps; k++) {
      const inputs = readInputs(sensingView(fs, DT), { start: k === 0, estop: false });
      mem = scan(FACTORY_PROGRAM, inputs, mem, DT).memory;
      const next = stepFactory(fs, DT);
      const a = actualOutputs(fs, next);
      const y = mem.bits;
      if (!!y.Y0 !== a.belt) firstBad ||= `${k} 벨트 Y0=${!!y.Y0} 실제=${a.belt}`;
      if (!!y.Y1 !== a.pickStarted) firstBad ||= `${k} 집기 Y1=${!!y.Y1} 실제=${a.pickStarted}`;
      if (a.toOk === null ? y.Y2 || y.Y3 : !!y.Y2 !== a.toOk || !!y.Y3 === a.toOk) firstBad ||= `${k} 목적지 Y2=${!!y.Y2} Y3=${!!y.Y3} 실제=${a.toOk}`;
      if (y.Y4) firstBad ||= `${k} 알람`;
      fs = next;
    }
    expect(firstBad).toBe("");
    expect(fs.stats.processed).toBeGreaterThanOrEqual(60);
  });
});

describe("비상정지 · 센서 고장", () => {
  it("비상정지: 벨트·로봇 출력과 운전 기억이 꺼지고, 풀기만 해서는 안 살아남, 운전 버튼을 눌러야 재시작", () => {
    const stopped = runInputs([{ X4: true }], DT, running);
    expect(stopped.bits).toMatchObject({ M0: false, Y0: false, Y1: false });
    expect(runInputs(repeat({}, 10), DT, stopped).bits.M0).toBe(false);
    expect(runInputs([{ X5: true }, {}], DT, stopped).bits).toMatchObject({ M0: true, Y0: true });
  });

  it("센서 고장(부품 있음인데 판정 없음): 3초 뒤 알람·운전 정지, 고장 중 리셋하면 3초 뒤 다시 알람, 고장 없애고 리셋하면 조용", () => {
    const stuck = { X0: true, X1: false };
    expect(runInputs(repeat(stuck, 174), DT, running).bits.Y4).toBeFalsy(); // 2.9초
    // 3초가 지나면 알람 → 알람 줄이 운전 줄 아래라 운전 정지는 다음 스캔 (실제 PLC 도 같음)
    const alarm = runInputs(repeat(stuck, 185), DT, running);
    expect(alarm.bits).toMatchObject({ Y4: true, M0: false });
    const reset = runInputs([{ ...stuck, X5: true }], DT, alarm);
    expect(reset.bits.Y4).toBe(false);
    expect(runInputs(repeat(stuck, 185), DT, reset).bits.Y4).toBe(true);
    const fixed = runInputs([{ X5: true }, ...repeat({}, 600)], DT, alarm);
    expect(fixed.bits).toMatchObject({ Y4: false, M0: true });
  });
});

describe("프로그램 · 신호 표", () => {
  it("모든 줄에 설명이 있고, 프로그램이 쓰는 모든 주소가 신호 표에 있음", () => {
    const used = new Set(FACTORY_PROGRAM.flatMap((r) => [r.coil.addr, ...contactsOf(r.cond).map((c) => c.addr)]));
    const table = new Set(IO_TABLE.map((p) => p.addr));
    expect(FACTORY_PROGRAM.every((r) => r.note.trim().length > 5)).toBe(true);
    expect([...used].filter((a) => !table.has(a))).toEqual([]);
  });
});
