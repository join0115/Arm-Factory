/**
 * 교대 근무 실행기 — 기존 공장 계산(stepFactory)을 바깥에서 감쌈.
 * 정지 중에는 공장을 멈추고 시계만 흐르게 하고, 카메라 잡음은 재보정 뒤 가동 시간에 따라 커짐.
 */
import { type Binned, type FactoryState, createFactory, setCameraNoise, stepFactory } from "../factory/factory";
import { DEFAULT_CAMERA } from "../factory/vision";
import { SHIFT, type ShiftConfig, type Stop, type StopKind, planStops } from "./stops";

export const DT = 1 / 60;
export const NOISE = { base: 10, perHour: 10, max: 60 } as const;

export type MinuteState = "run" | StopKind;
export interface HourStat {
  processed: number;
  okBin: number;
  ngBin: number;
  missorted: number; // 상자를 잘못 고른 수
  incomingDefects: number; // 들어온 부품이 원래 불량인 수 (입고 품질)
  chipped: number; // 그중 깨짐
  color: number; // 그중 색 불량
}
export interface ShiftRun {
  cfg: ShiftConfig;
  length: number; // 근무 길이 (초, 기본 8시간 — 테스트는 짧게)
  stops: Stop[];
  steps: number; // 진행한 걸음 수 (시계 = steps × DT, 오차가 쌓이지 않게 정수로)
  clock: number;
  factory: FactoryState;
  sinceRecal: number; // 마지막 재보정 뒤 가동 초
  minutes: MinuteState[]; // 1분마다 그 분이 시작할 때의 상태
  hours: HourStat[]; // 1시간 단위 집계
  runSteps: number; // 실제 가동 걸음 수 (정수로 세서 오차 없음)
  stopSteps: Record<StopKind, number>; // 실제로 멈춰 있던 걸음 수 (정지 종류별)
  runTime: number; // 실제 가동 초 = runSteps × DT
  stopped: Record<StopKind, number>; // 실제로 멈춰 있던 초 — 가동 + 정지 합 = 근무 (정지가 걸음 중간에 걸쳐도)
}

/** 재보정 뒤 가동 초 → 카메라 잡음 */
export const noiseAt = (sinceRecal: number) => Math.min(NOISE.max, NOISE.base + (NOISE.perHour * sinceRecal) / 3600);

/** 상자를 잘못 골랐는지: 정상인데 불량 상자, 불량인데 정상 상자 (불량 종류만 틀린 건 바르게 분류한 것) */
export const missorted = (b: Binned) => (b.verdict === "ok") !== (b.part.defect === "none");

export const shiftDone = (r: ShiftRun) => r.clock >= r.length - 1e-9;

const emptyHour = (): HourStat => ({ processed: 0, okBin: 0, ngBin: 0, missorted: 0, incomingDefects: 0, chipped: 0, color: 0 });

export function createShift(cfg: ShiftConfig, length: number = SHIFT.length): ShiftRun {
  const factory = createFactory(cfg.seed, { ...DEFAULT_CAMERA, noise: NOISE.base }, { linSpeed: cfg.linSpeed });
  return {
    cfg,
    length,
    stops: planStops(cfg, length),
    steps: 0,
    clock: 0,
    factory,
    sinceRecal: 0,
    minutes: [],
    hours: Array.from({ length: Math.ceil(length / 3600) }, emptyHour),
    runSteps: 0,
    stopSteps: { lunch: 0, jam: 0, recal: 0 },
    runTime: 0,
    stopped: { lunch: 0, jam: 0, recal: 0 },
  };
}

/** seconds 초 진행 (근무 끝을 넘지 않음). 몇 번에 나눠 불러도 결과가 같음 */
export function advanceShift(run: ShiftRun, seconds: number): ShiftRun {
  const total = Math.round(run.length / DT);
  const target = Math.min(total, run.steps + Math.round(seconds / DT));
  let { steps, factory, sinceRecal, runSteps } = run;
  const stopSteps = { ...run.stopSteps };
  const minutes = [...run.minutes];
  const hours = run.hours.map((h) => ({ ...h }));
  let si = 0; // 정지 목록에서 지금 볼 자리

  for (; steps < target; steps++) {
    const t = steps * DT;
    while (si < run.stops.length && run.stops[si].end <= t + 1e-9) si++;
    const stop = si < run.stops.length && run.stops[si].start <= t + 1e-9 ? run.stops[si] : null;

    // 1분마다: 상태 기록, 카메라 잡음 갱신
    const minute = Math.floor(t / 60 + 1e-9);
    if (minutes.length === minute) {
      minutes.push(stop ? stop.kind : "run");
      const noise = noiseAt(sinceRecal);
      if (factory.camera.noise !== noise) factory = setCameraNoise(factory, noise);
    }

    if (stop) {
      stopSteps[stop.kind]++;
      // 재보정이 끝나는 걸음에서 잡음 기준을 처음으로
      if (stop.kind === "recal" && t + DT >= stop.end - 1e-9) sinceRecal = 0;
      continue;
    }

    const okBefore = factory.bins.ok.length;
    const ngBefore = factory.bins.ng.length;
    factory = stepFactory(factory, DT);
    runSteps++;
    sinceRecal += DT;
    // 이번 걸음에 상자에 새로 들어간 부품 (늘어난 쪽 상자의 끝)
    const added = factory.bins.ok.length > okBefore ? factory.bins.ok.at(-1) : factory.bins.ng.length > ngBefore ? factory.bins.ng.at(-1) : undefined;
    if (added) {
      const h = hours[Math.min(hours.length - 1, Math.floor(t / 3600))];
      h.processed++;
      if (added.verdict === "ok") h.okBin++;
      else h.ngBin++;
      if (missorted(added)) h.missorted++;
      if (added.part.defect !== "none") {
        h.incomingDefects++;
        h[added.part.defect]++;
      }
    }
  }

  const stopped = { lunch: stopSteps.lunch * DT, jam: stopSteps.jam * DT, recal: stopSteps.recal * DT };
  return { ...run, steps, clock: steps * DT, factory, sinceRecal, minutes, hours, runSteps, stopSteps, runTime: runSteps * DT, stopped };
}
