/**
 * 인형뽑기 한 판 규칙 (순수 로직)
 *   시도 10번 — 집기 버튼을 누를 때 1번 사용, 출구로 나온 인형 점수 합계.
 *   한 번의 시도가 끝나(집게가 대기로 돌아오면) 빈자리를 새 인형으로 채우고, 10번을 다 쓰면 판 끝.
 */
import { type CraneEvent, type CraneInput, type CraneState, createCrane, stepCrane } from "./crane";
import { type Doll, type DollKind, PRIZES, fillPit } from "./prizes";

export const ATTEMPTS = 10;
export const MAX_SCORE = ATTEMPTS * PRIZES.rare.points; // 서버 점수 검증의 상한

export type GameInput = CraneInput;

export interface GameState {
  crane: CraneState;
  kinds: Record<number, DollKind>; // 인형 id → 종류
  attemptsLeft: number;
  score: number;
  caught: { id: number; kind: DollKind }[]; // 출구로 나온 인형 (인벤토리)
  over: boolean;
  rng: number; // 더미 채우기용 난수
  nextId: number;
  events: CraneEvent[]; // 이번 걸음에 크레인에서 일어난 일 (화면 효과용)
}

export function createGame(seed: number): GameState {
  const fill = fillPit([], seed, 1);
  return {
    crane: createCrane(fill.pit, (seed ^ 0x5bd1e995) >>> 0),
    kinds: Object.fromEntries((fill.pit as Doll[]).map((d) => [d.id, d.kind])),
    attemptsLeft: ATTEMPTS,
    score: 0,
    caught: [],
    over: false,
    rng: fill.rng,
    nextId: fill.nextId,
    events: [],
  };
}

export function stepGame(g: GameState, dt: number, input: GameInput): GameState {
  if (g.over) return g.events.length ? { ...g, events: [] } : g;

  const canPlay = g.attemptsLeft > 0;
  const drop = input.drop && canPlay && g.crane.phase === "ready";
  const crane0 = stepCrane(g.crane, dt, { dir: canPlay ? input.dir : 0, drop });
  let attemptsLeft = g.attemptsLeft - (drop ? 1 : 0);

  let { score, caught, kinds, rng, nextId } = g;
  for (const e of crane0.events) {
    if (e.type !== "delivered") continue;
    const kind = kinds[e.id];
    score += PRIZES[kind].points;
    caught = [...caught, { id: e.id, kind }];
  }

  // 시도가 끝나 대기로 돌아옴 → 더미 채우기, 다 썼으면 판 끝
  let crane = crane0;
  let over = false;
  if (g.crane.phase !== "ready" && crane0.phase === "ready") {
    const fill = fillPit(crane0.pit, rng, nextId);
    const added = (fill.pit as Doll[]).filter((d) => d.id >= nextId);
    kinds = { ...kinds, ...Object.fromEntries(added.map((d) => [d.id, d.kind])) };
    crane = { ...crane0, pit: fill.pit };
    ({ rng, nextId } = fill);
    over = attemptsLeft === 0;
  }
  attemptsLeft = Math.max(0, attemptsLeft);

  return { crane, kinds, attemptsLeft, score, caught, over, rng, nextId, events: crane0.events };
}
