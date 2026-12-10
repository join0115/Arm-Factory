/** 화면이 얼지 않게 교대 근무를 조금씩 계산 (한 프레임에 예산 ms 만큼) */
import { type IdealRun, type Oee, advanceIdeal, cachedIdeal, computeOee, idealValue, startIdeal } from "./oee";
import { type ShiftRun, advanceShift, createShift, shiftDone } from "./shift";
import { type ShiftConfig } from "./stops";

export const SLICE = 15; // 한 번에 진행하는 시간 (초) — 처음엔 코드가 덜 최적화돼 느려서 작게

/** 예산(ms) 안에서 SLICE 씩 진행. 최소 한 조각은 진행하고, 끝났으면 그대로 돌려줌 */
export function runSlice(run: ShiftRun, budgetMs: number, now: () => number): ShiftRun {
  if (shiftDone(run)) return run;
  const start = now();
  let r = run;
  do {
    r = advanceShift(r, SLICE);
  } while (!shiftDone(r) && now() - start < budgetMs);
  return r;
}

export const progress = (run: ShiftRun) => (shiftDone(run) ? 1 : run.clock / run.length);

// ── 다시 돌리기: 실행 번호로 앞 실행을 버림 ─────────────────

export interface RunnerState {
  id: number; // 실행 번호 (다시 돌릴 때마다 +1)
  cfg: ShiftConfig | null;
  run: ShiftRun | null; // 계산 중인 근무 (끝나면 null)
  ideal: number | IdealRun | null; // 이상 사이클 (아직 재는 중이면 IdealRun)
  finalRun: ShiftRun | null; // 마지막으로 다 계산한 근무 (그래프용)
  result: Oee | null; // 마지막 결과
  previous: Oee | null; // 그 전 결과 (비교용)
}

export const IDLE: RunnerState = { id: 0, cfg: null, run: null, ideal: null, finalRun: null, result: null, previous: null };

/** 새 실행 시작. 직전 결과는 previous 로 옮김 (계산 중이던 실행은 버려짐). ideal 을 주면 그 값 사용 (테스트용) */
export function startRun(s: RunnerState, cfg: ShiftConfig, length?: number, ideal?: number): RunnerState {
  return {
    ...s,
    id: s.id + 1,
    cfg,
    run: createShift(cfg, length),
    ideal: ideal ?? cachedIdeal(cfg.seed) ?? startIdeal(cfg.seed),
    result: null,
    previous: s.result ?? s.previous,
  };
}

/** 한 프레임 계산. id 가 지금 실행이 아니면(옛 실행) 아무것도 안 바꿈.
 *  이상 사이클을 아직 재는 중이면 그것부터 조금씩, 다 재면 근무를 조금씩, 근무가 끝나면 OEE 계산 */
export function tick(s: RunnerState, id: number, budgetMs: number, now: () => number): RunnerState {
  if (id !== s.id || !s.run || s.ideal === null) return s;
  if (typeof s.ideal !== "number") {
    const start = now();
    let r = s.ideal;
    let v: number | null = null;
    do {
      r = advanceIdeal(r, SLICE);
      v = idealValue(r);
    } while (v === null && now() - start < budgetMs);
    return { ...s, ideal: v ?? r };
  }
  const run = runSlice(s.run, budgetMs, now);
  if (!shiftDone(run)) return { ...s, run };
  return { ...s, run: null, finalRun: run, result: computeOee(run, s.ideal) };
}

// ── 작업 공간(Web Worker) ↔ 화면 메시지 ─────────────────

/** 그래프용 요약 (공장 전체 상태는 커서 보내지 않음) */
export type ShiftSummary = Pick<ShiftRun, "length" | "stops" | "minutes" | "hours">;
export const summarize = (r: ShiftRun): ShiftSummary => ({ length: r.length, stops: r.stops, minutes: r.minutes, hours: r.hours });

/** 화면 → 작업 공간: 이 번호로 이 조건을 계산해 줘 */
export interface RunRequest {
  id: number;
  cfg: ShiftConfig;
}
/** 작업 공간 → 화면: 진행 상황, 또는 끝난 결과 */
export type RunMessage =
  | { id: number; type: "progress"; progress: number; clock: number; measuringIdeal: boolean }
  | { id: number; type: "done"; result: Oee; summary: ShiftSummary };
