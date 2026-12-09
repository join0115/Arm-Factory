import { describe, expect, it } from "vitest";
import { DEFAULT_CRANE as C } from "../crane/crane";
import { ATTEMPTS } from "../crane/game";
import { PRIZES } from "../crane/prizes";
import { boxCount } from "./boxes";
import { summarizeLine } from "./stats";
import { DEFECT_RATE, type PlantState, createPlant, runPlant, shippedScore, stepPlant } from "./plant";

const DT = 1 / 60;
const IDLE = { dir: 0 as const, drop: false };

const placed = (p: PlantState) => Object.values(p.inspector.bins).reduce((n, b) => n + b.length, 0);
const inLine = (p: PlantState) =>
  boxCount(p.boxes) + (p.inspector.held ? 1 : 0) + placed(p);

/** 가장 가까운 인형을 정조준해 집기, 시도가 끝날 때까지 (watch: 매 걸음) */
function attempt(p: PlantState, watch?: (p: PlantState) => void): PlantState {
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
function playAll(seed: number, watch?: (p: PlantState) => void) {
  let p = createPlant(seed);
  for (let i = 0; i < ATTEMPTS; i++) p = attempt(p, watch);
  for (let i = 0; i < 60 * 300 && !p.finished; i++) {
    p = stepPlant(p, DT, IDLE);
    watch?.(p);
  }
  return p;
}

describe("새 판", () => {
  it(`라인 전체가 비어 있음: 빈 상자 1개, 기록 0, 점수 0, 더미 불량 비율 ${DEFECT_RATE}`, () => {
    const p = createPlant(4);
    expect(p.boxes.boxes).toHaveLength(1);
    expect(boxCount(p.boxes)).toBe(0);
    expect(p.inspector.records).toEqual([]);
    expect(shippedScore(p)).toBe(0);
    expect(p.finished).toBe(false);
    expect(p.game.defectRate).toBe(DEFECT_RATE);
  });
});

describe("크레인 → 상자 → 컨베이어 → 검사 로봇", () => {
  it("어느 순간에도 인형 보존: 잡은 수 = 상자 + 로봇이 든 것 + 4개 칸", () => {
    const p = playAll(11, (q) => expect(inLine(q)).toBe(q.game.caught.length));
    expect(p.game.caught.length).toBeGreaterThan(0);
  });

  it("화면 실적도 어느 순간에나 실제와 같음: 로트 합계 = 라인 안 인형, 출하·불량함 = 칸에 놓인 수", () => {
    let checked = 0;
    playAll(11, (q) => {
      const s = summarizeLine(q);
      expect(s.lots.reduce((a, l) => a + l.total, 0)).toBe(inLine(q));
      const b = q.inspector.bins;
      expect(s.shipped).toBe(b.common.length + b.uncommon.length + b.rare.length);
      expect(s.rejected).toBe(b.reject.length);
      checked++;
    });
    expect(checked).toBeGreaterThan(1000);
  });

  it("파이프라인: 게임이 끝나기 전에 검사 기록이 생김 (뽑는 동안 공장이 같이 돎)", () => {
    let firstRecord = Infinity, over = Infinity;
    playAll(11, (q) => {
      if (q.inspector.records.length && firstRecord === Infinity) firstRecord = q.time;
      if (q.game.over && over === Infinity) over = q.time;
    });
    expect(firstRecord).toBeLessThan(over);
  });

  it("상자에 담긴 인형은 크레인이 뽑은 그대로 (종류·불량), 로트 번호 순서", () => {
    const p = playAll(11);
    const caught = new Map(p.game.caught.map((c) => [c.id, c]));
    const lots = p.inspector.records.map((r) => r.doll.lot);
    expect([...lots].sort((a, b) => a - b)).toEqual(lots);
    for (const r of p.inspector.records) {
      expect(caught.get(r.doll.id)).toMatchObject({ kind: r.doll.kind, defect: r.doll.defect });
    }
  });

  it("끝나면 점수 = 진열대 3칸 인형 점수 합, 그 뒤로는 아무것도 변하지 않음", () => {
    const p = playAll(11);
    expect(p.finished).toBe(true);
    const sum = (["common", "uncommon", "rare"] as const).reduce(
      (n, k) => n + p.inspector.bins[k].length * PRIZES[k].points, 0);
    expect(shippedScore(p)).toBe(sum);
    expect(p.inspector.records).toHaveLength(p.game.caught.length);
    let q = p;
    for (let i = 0; i < 600; i++) q = stepPlant(q, DT, { dir: 1, drop: true });
    expect(shippedScore(q)).toBe(shippedScore(p));
    expect(q.inspector.records).toEqual(p.inspector.records);
  });

  it("빈손으로 끝나면 즉시 끝, 0점 (아무것도 없는 곳에 10번 집기)", () => {
    let p = createPlant(4);
    p = { ...p, game: { ...p.game, crane: { ...p.game.crane, pit: [] } } };
    for (let i = 0; i < ATTEMPTS; i++) {
      p = stepPlant(p, DT, { dir: 0, drop: true });
      for (let j = 0; j < 3600 && p.game.crane.phase !== "ready"; j++) p = stepPlant(p, DT, IDLE);
      p = { ...p, game: { ...p.game, crane: { ...p.game.crane, pit: [] } } }; // 다시 채운 더미도 치움
    }
    p = stepPlant(p, DT, IDLE);
    expect(p.game.over).toBe(true);
    expect(p.game.caught).toEqual([]);
    expect(p.finished).toBe(true);
    expect(shippedScore(p)).toBe(0);
  });
});

describe("알림", () => {
  it("출구로 나오면 상자에 담았다는 알림, 판정이 나오면 로트·이름·판정·칸 알림 (번호가 늘어남)", () => {
    const texts: string[] = [];
    let seq = 0;
    playAll(11, (q) => {
      if (q.notice && q.notice.seq !== seq) {
        expect(q.notice.seq).toBeGreaterThan(seq);
        seq = q.notice.seq;
        texts.push(q.notice.text);
      }
    });
    expect(texts.some((t) => t.includes("상자에 담았어요"))).toBe(true);
    expect(texts.some((t) => /^L-\d+ .+ → 📷 .+ → .+/.test(t))).toBe(true);
  });
});

describe("runPlant — 화면 한 프레임", () => {
  it("프레임 상한: 5초가 와도 0.1초만, 게임 중 배속은 무시, 0 이하는 그대로", () => {
    const p = createPlant(4);
    expect(runPlant(p, 5, IDLE, 1).time).toBeCloseTo(0.1, 9);
    expect(runPlant(p, 5, IDLE, 4).time).toBeCloseTo(0.1, 9);
    expect(runPlant(p, 0, IDLE, 1)).toBe(p);
    expect(runPlant(p, -1, IDLE, 1)).toBe(p);
  });

  it("게임이 끝난 뒤(정산 대기)에는 배속 적용: 4× → 0.4초", () => {
    let p = createPlant(4);
    p = { ...p, game: { ...p.game, over: true, attemptsLeft: 0 } };
    expect(runPlant(p, 5, IDLE, 4).time).toBeCloseTo(0.4, 9);
    expect(runPlant(p, 1 / 60, IDLE, 2).time).toBeCloseTo(2 / 60, 9);
  });
});
