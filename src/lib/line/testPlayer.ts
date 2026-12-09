/** 테스트 전용 도우미: 정조준 플레이어 (plant.test·score.test 가 같이 씀) */
import { DEFAULT_CRANE as C } from "../crane/crane";
import { ATTEMPTS } from "../crane/game";
import { boxCount } from "./boxes";
import { type PlantState, createPlant, stepPlant } from "./plant";

export const DT = 1 / 60;
export const IDLE = { dir: 0 as const, drop: false };

export const placed = (p: PlantState) => Object.values(p.inspector.bins).reduce((n, b) => n + b.length, 0);
export const inLine = (p: PlantState) =>
  boxCount(p.boxes) + (p.inspector.held ? 1 : 0) + placed(p);

/** 가장 가까운 인형을 정조준해 집기, 시도가 끝날 때까지 (watch: 매 걸음) */
export function attempt(p: PlantState, watch?: (p: PlantState) => void): PlantState {
  const step = (q: PlantState, input: typeof IDLE | { dir: -1 | 0 | 1; drop: boolean }) => {
    const n = stepPlant(q, DT, input);
    watch?.(n);
    return n;
  };
  const t = [...p.game.crane.pit].sort((a, b) => Math.abs(a.x - p.game.crane.x) - Math.abs(b.x - p.game.crane.x))[0];
  for (let i = 0; i < 6000 && Math.abs(p.game.crane.x - t.x) > 0.002; i++) {
    const sd = (p.game.crane.v * p.game.crane.v) / (2 * C.aMax);
    const d = t.x - p.game.crane.x;
    const dir = (Math.abs(d) > sd ? Math.sign(d) : 0) as -1 | 0 | 1;
    p = step(p, { dir, drop: false });
    if (dir === 0 && p.game.crane.v === 0) break;
  }
  for (let i = 0; i < 120; i++) p = step(p, IDLE);
  p = step(p, { dir: 0, drop: true });
  for (let i = 0; i < 3600 && p.game.crane.phase !== "ready"; i++) p = step(p, IDLE);
  return p;
}

/** 10번 시도 후 끝날 때까지 기다림 */
export function playAll(seed: number, watch?: (p: PlantState) => void) {
  let p = createPlant(seed);
  for (let i = 0; i < ATTEMPTS; i++) p = attempt(p, watch);
  for (let i = 0; i < 60 * 300 && !p.finished; i++) {
    p = stepPlant(p, DT, IDLE);
    watch?.(p);
  }
  return p;
}
