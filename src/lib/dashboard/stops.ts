/**
 * 교대 근무 정지 일정 — 점심(계획 정지), 부품 걸림(무작위), 카메라 재보정(주기)
 * 시각은 모두 근무 시작부터 잰 초. 같은 시드 = 같은 일정.
 */
import { rand } from "../factory/line";

export type StopKind = "lunch" | "jam" | "recal";
export interface Stop {
  kind: StopKind;
  start: number;
  end: number;
}
export interface ShiftConfig {
  seed: number;
  recalEvery: number | null; // 재보정 주기 (초), null = 안 함
  linSpeed: 50 | 100; // 로봇 직선 속도 %
}

export const SHIFT = {
  length: 8 * 3600,
  lunchStart: 4 * 3600,
  lunchLength: 3600,
  jamMeanGap: 45 * 60, // 걸림 사이 평균 간격 (지수 분포)
  jamMin: 60,
  jamMax: 180,
  recalLength: 5 * 60,
} as const;

/** 다른 정지와 겹치지 않는 시작 시각: 겹치면 그 정지 끝 직후로 밀기를 반복 */
function freeStart(placed: Stop[], start: number, len: number): number {
  let t = start;
  for (let moved = true; moved; ) {
    moved = false;
    for (const s of placed) {
      if (t < s.end && t + len > s.start) {
        t = s.end;
        moved = true;
      }
    }
  }
  return t;
}

/** 근무 길이(length) 안의 정지 목록 — 시작 순, 겹치지 않음. 근무 끝을 넘으면 잘리고, 끝 이후 시작은 버림 */
export function planStops(cfg: ShiftConfig, length: number = SHIFT.length): Stop[] {
  const placed: Stop[] = [];
  const add = (kind: StopKind, start: number, len: number) => {
    const t = freeStart(placed, start, len);
    if (t < length) placed.push({ kind, start: t, end: Math.min(t + len, length) });
    return t;
  };

  // 1) 점심 (계획 정지, 고정)
  if (SHIFT.lunchStart < length) add("lunch", SHIFT.lunchStart, SHIFT.lunchLength);

  // 2) 재보정: 주기의 배수 시각
  if (cfg.recalEvery !== null) {
    for (let t = cfg.recalEvery; t < length; t += cfg.recalEvery) add("recal", t, SHIFT.recalLength);
  }

  // 3) 걸림: 이전 걸림 끝부터 지수 분포 간격, 길이 1~3분
  let rng = (cfg.seed ^ 0x51ab7e1d) >>> 0 || 1;
  const random = () => {
    const [u, next] = rand(rng);
    rng = next;
    return u;
  };
  for (let prevEnd = 0; ; ) {
    const gap = -SHIFT.jamMeanGap * Math.log(1 - random());
    const len = SHIFT.jamMin + (SHIFT.jamMax - SHIFT.jamMin) * random();
    if (prevEnd + gap >= length) break;
    const t = add("jam", prevEnd + gap, len);
    if (t >= length) break;
    prevEnd = t + len;
  }

  return placed.sort((a, b) => a.start - b.start);
}
