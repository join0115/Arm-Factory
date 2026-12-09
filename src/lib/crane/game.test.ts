import { describe, expect, it } from "vitest";
import { DEFAULT_CRANE as C } from "./crane";
import { ATTEMPTS, type GameInput, type GameState, MAX_SCORE, createGame, stepGame } from "./game";
import { PIT_COUNT, PRIZES } from "./prizes";
import { aimInput, nearestItem } from "./testAim";

const DT = 1 / 60;
const IDLE: GameInput = { dir: 0, drop: false };

/** 사람처럼: 가장 가까운 인형 위로 가서 집기, 끝날 때까지 기다림 */
function playAttempt(g: GameState, pick: "nearest" | "rarest" = "nearest"): GameState {
  const target = pick === "rarest" ? [...g.crane.pit].sort((a, b) => b.h - a.h || 0)[0] : nearestItem(g.crane);
  for (let i = 0; i < 6000; i++) {
    const a = aimInput(g.crane, target);
    if (!a) break;
    g = stepGame(g, DT, { ...a, drop: false });
  }
  for (let i = 0; i < 120; i++) g = stepGame(g, DT, IDLE);
  g = stepGame(g, DT, { dir: 0, drop: true });
  for (let i = 0; i < 3600 && g.crane.phase !== "ready"; i++) g = stepGame(g, DT, IDLE);
  return stepGame(g, DT, IDLE);
}

function playAll(seed: number): GameState {
  let g = createGame(seed);
  for (let i = 0; i < ATTEMPTS; i++) g = playAttempt(g);
  return g;
}

describe("한 판 시작", () => {
  it(`시도 ${ATTEMPTS}번, 점수 0, 더미 ${PIT_COUNT}개, 진행 중`, () => {
    const g = createGame(1);
    expect(g.attemptsLeft).toBe(ATTEMPTS);
    expect(g.score).toBe(0);
    expect(g.crane.pit).toHaveLength(PIT_COUNT);
    expect(g.over).toBe(false);
    expect(g.caught).toEqual([]);
  });

  it("최고 점수 = 시도 수 × 희귀 점수 (서버 검증에 쓸 값)", () => {
    expect(MAX_SCORE).toBe(ATTEMPTS * PRIZES.rare.points);
  });
});

describe("시도 세기", () => {
  it("집기 버튼을 누를 때 1번 줄고, 하강·운반 중에 또 눌러도 더 줄지 않음", () => {
    let g = createGame(2);
    g = stepGame(g, DT, { dir: 0, drop: true });
    expect(g.attemptsLeft).toBe(ATTEMPTS - 1);
    for (let i = 0; i < 300; i++) g = stepGame(g, DT, { dir: 0, drop: true });
    expect(g.attemptsLeft).toBe(ATTEMPTS - 1);
  });

  it("이동만 해서는 시도가 줄지 않음", () => {
    let g = createGame(2);
    for (let i = 0; i < 120; i++) g = stepGame(g, DT, { dir: 1, drop: false });
    expect(g.attemptsLeft).toBe(ATTEMPTS);
  });
});

describe("점수와 더미", () => {
  it("출구로 나온 인형만큼 점수, 잡은 목록의 점수 합 = 점수", () => {
    let g = createGame(3);
    let sawCatch = false;
    for (let i = 0; i < ATTEMPTS; i++) {
      const before = g.score;
      g = playAttempt(g);
      const last = g.caught.at(-1);
      if (g.score > before) {
        sawCatch = true;
        expect(g.score - before).toBe(PRIZES[last!.kind].points);
      }
    }
    expect(sawCatch).toBe(true);
    expect(g.score).toBe(g.caught.reduce((a, c) => a + PRIZES[c.kind].points, 0));
  });

  it("시도가 끝나 대기로 돌아오면 더미를 다시 채움", () => {
    let g = createGame(4);
    for (let i = 0; i < 5; i++) {
      g = playAttempt(g);
      if (!g.over) expect(g.crane.pit).toHaveLength(PIT_COUNT);
    }
  });

  it("인형은 사라지거나 복제되지 않음: 지금까지 만든 인형 수 = 더미 + 잡은 인형", () => {
    let g = createGame(5);
    for (let i = 0; i < ATTEMPTS; i++) {
      g = playAttempt(g);
      expect(g.crane.pit.length + g.caught.length).toBe(g.nextId - 1);
    }
  });
});

describe("판 끝", () => {
  it(`${ATTEMPTS}번을 다 쓰면 끝, 이후 입력은 무시, 점수는 0~최고점`, () => {
    const g = playAll(6);
    expect(g.over).toBe(true);
    expect(g.attemptsLeft).toBe(0);
    const after = stepGame(g, DT, { dir: 1, drop: true });
    expect(after.crane.x).toBe(g.crane.x);
    expect(after.attemptsLeft).toBe(0);
    expect(g.score).toBeGreaterThanOrEqual(0);
    expect(g.score).toBeLessThanOrEqual(MAX_SCORE);
  });

  it("마지막 시도는 인형이 출구로 나올 때까지 기다린 뒤 끝남 (마지막 점수도 반영)", () => {
    let g = createGame(7);
    for (let i = 0; i < ATTEMPTS - 1; i++) g = playAttempt(g);
    expect(g.over).toBe(false);
    g = stepGame(g, DT, { dir: 0, drop: true });
    expect(g.attemptsLeft).toBe(0);
    expect(g.over).toBe(false); // 아직 집게가 움직이는 중
    for (let i = 0; i < 3600 && !g.over; i++) g = stepGame(g, DT, IDLE);
    expect(g.over).toBe(true);
    expect(g.crane.phase).toBe("ready");
  });

  it("같은 시드·같은 조작 → 같은 판 (재현 가능)", () => {
    expect(playAll(8)).toEqual(playAll(8));
  });
});

describe("불량이 섞인 판 (통합 라인용)", () => {
  it("createGame(seed, 0.2): defects 맵이 더미 전체를 덮고, 뽑힌 인형에 defect 가 실림", () => {
    let g = createGame(5, 0.2);
    const covered = (s: GameState) => s.crane.pit.every((d) => s.defects[d.id] !== undefined);
    expect(covered(g)).toBe(true);
    for (let i = 0; i < ATTEMPTS; i++) {
      g = playAttempt(g);
      expect(covered(g)).toBe(true);
    }
    expect(g.caught.length).toBeGreaterThan(0);
    for (const c of g.caught) expect(c.defect).toBe(g.defects[c.id]);
  });

  it("시드 30개 판 전체에서 더미에 나온 불량 비율이 0.2 근처 (0.12~0.28)", () => {
    let bad = 0, total = 0;
    for (let seed = 1; seed <= 30; seed++) {
      let g = createGame(seed, 0.2);
      for (let i = 0; i < 3; i++) g = playAttempt(g);
      const all = Object.values(g.defects);
      total += all.length;
      bad += all.filter((d) => d !== "none").length;
    }
    expect(bad / total).toBeGreaterThan(0.12);
    expect(bad / total).toBeLessThan(0.28);
  });

  it("기본(불량 0) 판의 뽑힌 인형은 모두 none", () => {
    const g = playAll(3);
    for (const c of g.caught) expect(c.defect).toBe("none");
  });
});

describe("앞뒤 조작 (5주차)", () => {
  it("↓ 를 누르면 게임 안 크레인도 앞으로, 시도를 다 쓰면 앞뒤도 안 먹음", () => {
    let g = createGame(1);
    for (let i = 0; i < 60; i++) g = stepGame(g, DT, { dir: 0, depth: 1, drop: false });
    expect(g.crane.z).toBeGreaterThan(C.exitZ + 0.05);
    const done = { ...g, attemptsLeft: 0 };
    const z0 = done.crane.z;
    let h = done;
    for (let i = 0; i < 180; i++) h = stepGame(h, DT, { dir: 0, depth: -1, drop: false });
    expect(h.crane.z).toBeGreaterThanOrEqual(z0 - 0.03); // 손 뗀 뒤 미끄러지는 정도만
  });
});
