/**
 * 인형뽑기 화면 전체 상태: 크레인 게임 + 미끄럼틀 + 정리 로봇 (순수 로직)
 *   출구로 나온 인형 → 미끄럼틀을 CHUTE_TIME 초 동안 미끄러져 → 받침대(로봇 대기열) → 진열대
 */
import { type Notice, noticeFor } from "./display";
import { type GameInput, type GameState, createGame, stepGame } from "./game";
import type { DollKind } from "./prizes";
import { type SorterState, createSorter, enqueue, stepSorter } from "./sorter";

export const CHUTE_TIME = 0.8;
const MAX_FRAME_DT = 0.1; // 탭을 비웠다 돌아와도 순간이동하지 않게

export interface ArcadeState {
  time: number;
  game: GameState;
  chute: { id: number; kind: DollKind; t: number }[]; // 미끄럼틀 위 (t: 0 → CHUTE_TIME)
  sorter: SorterState;
  notice: (Notice & { seq: number }) | null; // 방금 결과 알림 (seq: 새 알림마다 +1)
}

export function createArcade(seed: number): ArcadeState {
  return { time: 0, game: createGame(seed), chute: [], sorter: createSorter(), notice: null };
}

export function stepArcade(a: ArcadeState, dt: number, input: GameInput): ArcadeState {
  const game = stepGame(a.game, dt, input);
  let chute = a.chute.map((c) => ({ ...c, t: c.t + dt }));
  for (const e of game.events) {
    if (e.type === "delivered") chute = [...chute, { id: e.id, kind: game.kinds[e.id], t: 0 }];
  }
  let sorter = a.sorter;
  for (const c of chute) if (c.t >= CHUTE_TIME) sorter = enqueue(sorter, { id: c.id, kind: c.kind });
  chute = chute.filter((c) => c.t < CHUTE_TIME);
  sorter = stepSorter(sorter, dt);
  const n = noticeFor(game.events, game.kinds);
  const notice = n ? { ...n, seq: (a.notice?.seq ?? 0) + 1 } : a.notice;
  return { time: a.time + dt, game, chute, sorter, notice };
}

/** 화면에서 realDt 초가 흘렀을 때 (최대 0.1초) */
export function runArcade(a: ArcadeState, realDt: number, input: GameInput): ArcadeState {
  const dt = Math.min(realDt, MAX_FRAME_DT);
  if (!(dt > 0)) return a;
  return stepArcade(a, dt, input);
}
