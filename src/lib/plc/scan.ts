/**
 * PLC 한 번의 스캔: 입력 읽기 → 래더를 위에서 아래로 계산 → 출력·기억 쓰기 (화면과 무관한 순수 함수)
 * 같은 스캔 안에서는 위 줄이 쓴 M·Y 를 아래 줄이 바로 읽음 (일반 PLC 와 같음)
 */
import { type Addr, type Cond, type Program } from "./ladder";

export type Bits = Record<string, boolean>;
export interface PlcMemory {
  bits: Bits; // Y·M·T 비트 (X 는 매 스캔 새로 읽으니 넣지 않음)
  timers: Record<string, number>; // 타이머 경과 초
}
export const EMPTY_MEMORY: PlcMemory = { bits: {}, timers: {} };

export interface ScanResult {
  memory: PlcMemory;
  rungs: { power: boolean; contacts: boolean[] }[]; // 줄마다: 코일까지 통했나 / 접점마다 통했나 (왼→오)
}

/** 접점을 그리는 순서 (왼→오, 병렬은 위→아래) */
export function contactsOf(cond: Cond): { kind: "no" | "nc"; addr: Addr }[] {
  return cond.kind === "and" || cond.kind === "or" ? cond.items.flatMap(contactsOf) : [cond];
}

const evalCond = (c: Cond, bits: Bits): boolean =>
  c.kind === "no" ? !!bits[c.addr] : c.kind === "nc" ? !bits[c.addr] : c.kind === "and" ? c.items.every((i) => evalCond(i, bits)) : c.items.some((i) => evalCond(i, bits));

export function scan(program: Program, inputs: Bits, memory: PlcMemory, dt: number): ScanResult {
  const bits: Bits = { ...memory.bits, ...inputs }; // 입력 읽기
  const timers = { ...memory.timers };
  const rungs = program.map(({ cond, coil }) => {
    const contacts = contactsOf(cond).map((c) => (c.kind === "no" ? !!bits[c.addr] : !bits[c.addr]));
    const power = evalCond(cond, bits);
    switch (coil.kind) {
      case "out":
        bits[coil.addr] = power;
        break;
      case "set":
        if (power) bits[coil.addr] = true;
        break;
      case "rst":
        if (power) bits[coil.addr] = false;
        break;
      case "ton": {
        const elapsed = power ? Math.min(coil.preset, (timers[coil.addr] ?? 0) + dt) : 0;
        timers[coil.addr] = elapsed;
        bits[coil.addr] = elapsed >= coil.preset;
        break;
      }
    }
    return { power, contacts };
  });
  const kept = Object.fromEntries(Object.entries(bits).filter(([k]) => !k.startsWith("X")));
  return { memory: { bits: kept, timers }, rungs };
}
