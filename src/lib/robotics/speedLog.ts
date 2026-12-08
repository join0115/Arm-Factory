/**
 * 재생 중 관절 속도 기록 (속도 그래프용). 시각 t 는 '재생 시간'이라 일시정지 동안은 흐르지 않는다.
 */
import type { Joints } from "./kinematics";

export interface SpeedSample {
  t: number; // 재생 시간 (s)
  qd: Joints; // 관절 속도 (rad/s)
}

/** 최근 windowSec 초만 남기고 새 기록을 붙인 새 배열 */
export function pushSample(log: SpeedSample[], sample: SpeedSample, windowSec: number): SpeedSample[] {
  const last = log.at(-1);
  if (last && sample.t < last.t) return [sample]; // 새로 재생 시작
  const base = last && sample.t === last.t ? log.slice(0, -1) : log;
  const from = sample.t - windowSec;
  const start = base.findIndex((x) => x.t >= from);
  return [...(start < 0 ? [] : base.slice(start)), sample];
}

export function peakSpeeds(log: SpeedSample[]): Joints {
  const peak: Joints = [0, 0, 0];
  for (const { qd } of log) for (let i = 0; i < 3; i++) peak[i] = Math.max(peak[i], Math.abs(qd[i]));
  return peak;
}

/** 시각 t 에 가장 가까운 기록 (기록은 시간순) */
export function nearestSample(log: SpeedSample[], t: number): SpeedSample | null {
  let best: SpeedSample | null = null;
  for (const x of log) if (!best || Math.abs(x.t - t) < Math.abs(best.t - t)) best = x;
  return best;
}
