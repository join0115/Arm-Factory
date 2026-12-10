/**
 * OEE (설비 종합 효율) = 가동률 × 성능 × 품질 — 대상: 로봇 분류 셀
 * - 계획 가동 시간 = 근무 − 계획 정지(점심)
 * - 가동률 = 실제 가동 ÷ 계획 가동 (걸림·재보정이 손실)
 * - 성능 = 이상 사이클 × 처리 수 ÷ 실제 가동. 손실은 둘로 나눠 봄:
 *     속도 손실 = 로봇이 이상보다 느리게 돈 시간, 부품 대기 = 로봇이 다음 부품을 기다린 시간 (공회전·짧은 멈춤)
 * - 품질 = 바르게 분류한 수 ÷ 처리 수 (원래 불량으로 들어온 부품은 셀 잘못이 아님 → 입고 불량률로 따로)
 */
import { type FactoryState, createFactory, stepFactory } from "../factory/factory";
import { type ShiftRun } from "./shift";

export type LossKind = "jam" | "recal" | "speed" | "wait" | "quality";
export interface Oee {
  shift: number;
  planned: number;
  runTime: number;
  downtime: { jam: number; recal: number };
  processed: number;
  good: number;
  missorted: number;
  incomingDefectRate: number;
  idealCycle: number;
  actualCycle: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  losses: { kind: LossKind; seconds: number }[]; // 큰 순
  diagnosis: string;
}

const IDEAL_RUN = 1800; // 이상 사이클을 잴 때 돌리는 시간 (초)
const idealCache = new Map<number, number>();

/** 이상 사이클 재기 (화면이 얼지 않게 조금씩 진행할 수 있음) */
export interface IdealRun {
  seed: number;
  f: FactoryState;
  t: number; // 진행한 초
}
export const startIdeal = (seed: number): IdealRun => ({ seed, f: createFactory(seed, undefined, { linSpeed: 100 }), t: 0 });

export function advanceIdeal(r: IdealRun, seconds: number): IdealRun {
  let f = r.f;
  const n = Math.min(Math.round(seconds * 60), Math.round((IDEAL_RUN - r.t) * 60));
  for (let i = 0; i < n; i++) f = stepFactory(f, 1 / 60);
  return { seed: r.seed, f, t: r.t + n / 60 };
}

/** 다 쟀으면 평균 사이클 (그리고 시드별로 기억), 아직이면 null */
export function idealValue(r: IdealRun): number | null {
  if (r.t < IDEAL_RUN - 1e-9) return null;
  const ct = r.f.stats.cycleTimes;
  const v = ct.reduce((a, b) => a + b, 0) / ct.length;
  idealCache.set(r.seed, v);
  return v;
}

export const cachedIdeal = (seed: number) => idealCache.get(seed) ?? null;

/** 이상 사이클: 같은 공장을 직선 100% 로, 정지 없이 30분 돌린 평균 사이클 (시드별로 한 번만 계산) */
export function idealCycle(seed: number): number {
  return cachedIdeal(seed) ?? idealValue(advanceIdeal(startIdeal(seed), IDEAL_RUN))!;
}

const sumStops = (run: ShiftRun, kind: string) => run.stops.filter((s) => s.kind === kind).reduce((a, s) => a + s.end - s.start, 0);
const min = (s: number) => Math.round(s / 60);

function diagnose(top: LossKind, o: Omit<Oee, "diagnosis">, run: ShiftRun): string {
  switch (top) {
    case "speed":
      return run.cfg.linSpeed < 100
        ? `가장 큰 손실은 속도 손실 — 로봇 직선 이동이 ${run.cfg.linSpeed}%라 사이클 ${o.actualCycle.toFixed(1)}초 (이상 ${o.idealCycle.toFixed(1)}초). 직선 100%로 돌려 보세요`
        : `가장 큰 손실은 속도 손실 — 사이클 ${o.actualCycle.toFixed(1)}초가 이상 ${o.idealCycle.toFixed(1)}초보다 느림 (걸림 뒤 재시작 등)`;
    case "wait":
      return `가장 큰 손실은 부품 대기 — 로봇이 한 개 처리할 때마다 다음 부품을 평균 ${(o.losses.find((l) => l.kind === "wait")!.seconds / Math.max(1, o.processed)).toFixed(1)}초 기다려요. 벨트 속도나 부품 간격(공급)을 손봐야 해요`;
    case "jam":
      return `가장 큰 손실은 부품 걸림 정지 — ${run.stops.filter((s) => s.kind === "jam").length}번, 총 ${min(o.downtime.jam)}분. 컨베이어 걸림 원인부터 잡아야 해요`;
    case "recal":
      return `가장 큰 손실은 카메라 재보정 정지 — 총 ${min(o.downtime.recal)}분. 주기를 늘려 보세요 (대신 잡음이 커져 오분류가 늘 수 있어요)`;
    case "quality":
      return `가장 큰 손실은 품질 — 상자를 잘못 고른 부품 ${o.missorted}개. 카메라 잡음이 커진 탓이니 재보정 주기를 줄여 보세요`;
  }
}

export function computeOee(run: ShiftRun, ideal: number): Oee {
  const planned = run.length - sumStops(run, "lunch");
  const downtime = { jam: sumStops(run, "jam"), recal: sumStops(run, "recal") };
  const runTime = run.runTime;
  const processed = run.hours.reduce((a, h) => a + h.processed, 0);
  const missorted = run.hours.reduce((a, h) => a + h.missorted, 0);
  const incoming = run.hours.reduce((a, h) => a + h.incomingDefects, 0);
  const good = processed - missorted;
  const ct = run.factory.stats.cycleTimes;
  const actualCycle = ct.length ? ct.reduce((a, b) => a + b, 0) / ct.length : 0;
  // 성능 손실 = 가동 − 이상 사이클 × 처리 → 속도 손실(사이클이 느림) + 부품 대기(사이클 사이에 기다림)
  const perfLoss = Math.max(0, runTime - ideal * processed);
  const speedLoss = Math.min(perfLoss, Math.max(0, (actualCycle - ideal) * processed));

  const availability = planned > 0 ? runTime / planned : 0;
  const performance = runTime > 0 ? Math.min(1, (ideal * processed) / runTime) : 0;
  const quality = processed > 0 ? good / processed : 1;

  const losses = (
    [
      { kind: "jam", seconds: downtime.jam },
      { kind: "recal", seconds: downtime.recal },
      { kind: "speed", seconds: speedLoss },
      { kind: "wait", seconds: perfLoss - speedLoss },
      { kind: "quality", seconds: ideal * missorted },
    ] as { kind: LossKind; seconds: number }[]
  ).sort((a, b) => b.seconds - a.seconds);

  const base = {
    shift: run.length,
    planned,
    runTime,
    downtime,
    processed,
    good,
    missorted,
    incomingDefectRate: processed > 0 ? incoming / processed : 0,
    idealCycle: ideal,
    actualCycle,
    availability,
    performance,
    quality,
    oee: availability * performance * quality,
    losses,
  };
  return { ...base, diagnosis: diagnose(losses[0].kind, base, run) };
}
