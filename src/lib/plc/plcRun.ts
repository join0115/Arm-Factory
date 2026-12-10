/**
 * PLC 탭의 실행 상태 (화면과 무관한 순수 함수 — 테스트됨)
 * - 따라 보기: 공장 상태에서 입력을 읽어 나란히 스캔 (공장 제어는 그대로, 섀도 운전)
 * - 직접 해 보기: 공장은 멈추고, 사람이 켠 입력으로 스캔 (강제 입력)
 */
import { type FactoryState, stepFactory } from "../factory/factory";
import { readInputs, sensingView } from "./factoryIo";
import { type Addr } from "./ladder";
import { FACTORY_PROGRAM } from "./program";
import { type Bits, EMPTY_MEMORY, type PlcMemory, type ScanResult, scan } from "./scan";

export type PlcMode = "follow" | "force";

export interface PlcRun {
  mode: PlcMode;
  memory: PlcMemory;
  inputs: Bits; // 마지막 스캔의 입력 (화면 표시용)
  forced: Bits; // 직접 해 보기에서 켠 입력
  startPulse: number; // 운전 버튼 눌림 남은 초 (눌렀다 떼는 버튼)
  last: ScanResult | null;
  scans: number;
  lastOnAt: Record<string, number>; // 비트가 마지막으로 켜져 있던 PLC 시각 — 한 스캔짜리 펄스도 "방금 켜짐"으로 보이게
  clock: number; // PLC 시계 (초)
}

const PULSE = 0.3; // 운전 버튼을 누르고 있는 시간 (초)
const FIRST_SCAN = 1e-9; // 따라 보기 시작: 첫 스캔에만 운전 버튼

export const startFollow = (): PlcRun => ({
  mode: "follow",
  memory: EMPTY_MEMORY,
  inputs: {},
  forced: {},
  startPulse: FIRST_SCAN,
  last: null,
  scans: 0,
  lastOnAt: {},
  clock: 0,
});

/** 입력으로 한 번 스캔하고 시계·펄스·켜짐 기록을 갱신 */
function tick(r: PlcRun, inputs: Bits, dt: number): PlcRun {
  const last = scan(FACTORY_PROGRAM, inputs, r.memory, dt);
  const clock = r.clock + dt;
  const lastOnAt = { ...r.lastOnAt };
  for (const [k, v] of Object.entries(last.memory.bits)) if (v) lastOnAt[k] = clock;
  return { ...r, memory: last.memory, inputs, last, scans: r.scans + 1, lastOnAt, clock, startPulse: Math.max(0, r.startPulse - dt) };
}

/** 따라 보기 한 스캔. 운전 버튼은 따라 보기를 시작한 첫 스캔에만 눌림 */
export const followTick = (r: PlcRun, fs: FactoryState, dt: number): PlcRun => ({
  ...tick(r, readInputs(fs, { start: r.startPulse > 0, estop: false }), dt),
  startPulse: 0,
});

// runFactory(factory.ts)와 같은 나누기 — 공장 코드를 바꾸지 않으려고 값을 옮겨 둠, 결과가 같은지는 테스트로 확인
const MAX_FRAME_DT = 0.1;
const MAX_STEP = 1 / 60;

/**
 * 화면 한 프레임: 공장을 runFactory 와 똑같이 여러 걸음 진행하면서, 걸음마다 공장이 결정하는 순간의
 * 신호(벨트 이동 직후 = sensingView)로 한 번씩 스캔. 프레임 끝 상태만 보면 한 걸음짜리 신호(집기 시작)를 놓침.
 */
export function followFrame(r: PlcRun, fs: FactoryState, realDt: number, speed: number): { fs: FactoryState; run: PlcRun } {
  const total = Math.min(realDt, MAX_FRAME_DT) * speed;
  if (!(total > 0)) return { fs, run: r };
  const n = Math.ceil(total / MAX_STEP - 1e-9);
  const h = total / n;
  let s = fs;
  let run = r;
  for (let i = 0; i < n; i++) {
    run = followTick(run, sensingView(s, h), h);
    s = stepFactory(s, h);
  }
  return { fs: s, run };
}

/** 직접 해 보기로: 지금 공장의 입력을 시작값으로 (운전 버튼은 뗀 상태) */
export function enterForce(r: PlcRun, fs: FactoryState): PlcRun {
  return { ...r, mode: "force", forced: { ...readInputs(fs, { start: false, estop: false }) }, startPulse: 0 };
}

export const forceTick = (r: PlcRun, dt: number): PlcRun => tick(r, { ...r.forced, X5: r.startPulse > 0 }, dt);

/** 입력 하나 누르기: 운전 버튼(X5)은 0.3초 눌렀다 뗌, 나머지는 켜고 끔 */
export function toggleInput(r: PlcRun, addr: Addr): PlcRun {
  if (addr === "X5") return { ...r, startPulse: PULSE };
  return { ...r, forced: { ...r.forced, [addr]: !r.forced[addr] } };
}

/** 강제 입력을 모두 끔 (기억은 그대로) — 들어간 순간 공장 입력이 켜져 있어도 깨끗한 상태에서 시작할 수 있게 */
export const clearForced = (r: PlcRun): PlcRun => ({ ...r, forced: Object.fromEntries(Object.keys(r.forced).map((k) => [k, false])), startPulse: 0 });

/**
 * 따라 보기로 돌아가기: 강제 입력을 버리고 기억도 처음부터 (운전 버튼 한 번).
 * 공장은 래더가 제어하지 않으므로(섀도) 직접 해 보기에서 바뀐 기억을 이어 갈 이유가 없음.
 */
export const backToFollow = (r: PlcRun): PlcRun => ({ ...startFollow(), scans: r.scans, clock: r.clock, lastOnAt: r.lastOnAt });

/** 최근 within 초 안에 켜져 있었나 (기본 0.5초) */
export const recentlyOn = (r: PlcRun, addr: Addr, within = 0.5): boolean =>
  r.lastOnAt[addr] !== undefined && r.clock - r.lastOnAt[addr] <= within;
