import { describe, expect, it } from "vitest";
import { DEFAULT_CRANE as C } from "./crane";
import { ATTEMPTS } from "./game";
import { CHUTE_TIME, type ArcadeState, createArcade, runArcade, stepArcade } from "./arcade";

const DT = 1 / 60;
const IDLE = { dir: 0 as const, drop: false };

/** 인형이 실려 있는 곳 전체 = 잡은 인형 수 */
const inFlow = (a: ArcadeState) =>
  a.chute.length +
  a.sorter.queue.length +
  (a.sorter.held ? 1 : 0) +
  a.sorter.shelves.common.length +
  a.sorter.shelves.uncommon.length +
  a.sorter.shelves.rare.length;

/** 가장 가까운 인형을 정조준해 집기, 시도가 끝날 때까지 */
function attempt(a: ArcadeState): ArcadeState {
  const t = [...a.game.crane.pit].sort((p, q) => Math.abs(p.x - a.game.crane.x) - Math.abs(q.x - a.game.crane.x))[0];
  for (let i = 0; i < 6000 && Math.abs(a.game.crane.x - t.x) > 0.002; i++) {
    const sd = (a.game.crane.v * a.game.crane.v) / (2 * C.aMax);
    const d = t.x - a.game.crane.x;
    const dir = Math.abs(d) > sd ? Math.sign(d) : 0;
    a = stepArcade(a, DT, { dir: dir as -1 | 0 | 1, drop: false });
    if (dir === 0 && a.game.crane.v === 0) break;
  }
  for (let i = 0; i < 120; i++) a = stepArcade(a, DT, IDLE);
  a = stepArcade(a, DT, { dir: 0, drop: true });
  for (let i = 0; i < 3600 && a.game.crane.phase !== "ready"; i++) a = stepArcade(a, DT, IDLE);
  return a;
}

describe("크레인 → 미끄럼틀 → 정리 로봇", () => {
  it("뽑은 인형은 미끄럼틀을 지나 받침대(로봇 대기열)로, 결국 자기 종류 진열대에", () => {
    let a = createArcade(3);
    let delivered = 0;
    for (let i = 0; i < ATTEMPTS && delivered === 0; i++) {
      a = attempt(a);
      delivered = a.game.caught.length;
    }
    expect(delivered).toBeGreaterThan(0);
    const first = a.game.caught[0];
    for (let i = 0; i < 60 * 60; i++) a = stepArcade(a, DT, IDLE);
    expect(a.sorter.shelves[first.kind].map((d) => d.id)).toContain(first.id);
    expect(a.chute).toEqual([]);
  });

  it(`미끄럼틀은 ${CHUTE_TIME}초 걸림: 나온 직후엔 미끄럼틀, 그 뒤 로봇 대기열`, () => {
    let a = createArcade(3);
    for (let i = 0; i < ATTEMPTS && a.chute.length === 0; i++) {
      a = attempt(a);
      // 시도가 끝나는 순간(대기 복귀)은 인형이 나온 뒤 놓기 시간(0.4초)이 지났으므로 아직 미끄럼틀 위
    }
    expect(a.chute.length).toBeGreaterThan(0);
    const id = a.chute[0].id;
    for (let t = 0; t < CHUTE_TIME + 0.05; t += DT) a = stepArcade(a, DT, IDLE);
    expect(a.chute.some((c) => c.id === id)).toBe(false);
    expect([...a.sorter.queue.map((q) => q.id), a.sorter.held?.id]).toContain(id);
  });

  it("어느 순간에도 인형은 사라지거나 복제되지 않음: 잡은 수 = 미끄럼틀 + 대기열 + 들고 있음 + 진열대", () => {
    let a = createArcade(5);
    for (let i = 0; i < ATTEMPTS; i++) {
      a = attempt(a);
      expect(inFlow(a)).toBe(a.game.caught.length);
    }
    for (let i = 0; i < 60 * 120; i++) {
      a = stepArcade(a, DT, IDLE);
      expect(inFlow(a)).toBe(a.game.caught.length);
    }
  });

  it("입력은 크레인으로 전달: 집기 버튼 → 시도 1번 사용", () => {
    const a = stepArcade(createArcade(1), DT, { dir: 0, drop: true });
    expect(a.game.attemptsLeft).toBe(ATTEMPTS - 1);
  });

  it("판이 끝나도 정리 로봇은 남은 인형을 마저 정리", () => {
    let a = createArcade(6);
    for (let i = 0; i < ATTEMPTS; i++) a = attempt(a);
    expect(a.game.over).toBe(true);
    for (let i = 0; i < 60 * 120; i++) a = stepArcade(a, DT, IDLE);
    expect(a.chute.length + a.sorter.queue.length).toBe(0);
    expect(a.sorter.phase).toBe("wait");
  });
});

describe("runArcade — 화면 한 프레임", () => {
  it("탭을 오래 비웠다 와도(5초) 한 프레임은 최대 0.1초만 진행", () => {
    const a = runArcade(createArcade(1), 5, IDLE);
    expect(a.time).toBeCloseTo(0.1, 9);
  });

  it("시간이 0 이하면 그대로", () => {
    const a = createArcade(1);
    expect(runArcade(a, 0, IDLE)).toBe(a);
  });
});

describe("방금 결과 알림", () => {
  it("처음엔 없음, 시도가 끝나면 알림이 생기고 번호가 늘어남 (화면이 새 알림을 구분)", () => {
    let a = createArcade(3);
    expect(a.notice).toBeNull();
    a = attempt(a);
    expect(a.notice).not.toBeNull();
    const first = a.notice!.seq;
    a = attempt(a);
    expect(a.notice!.seq).toBeGreaterThan(first);
  });

  it("뽑은 인형이 있으면 그 알림 문구에 점수가 있음", () => {
    let a = createArcade(3);
    for (let i = 0; i < ATTEMPTS && a.game.caught.length === 0; i++) a = attempt(a);
    expect(a.notice!.tone === "good" || a.notice!.tone === "lucky").toBe(true);
    expect(a.notice!.text).toMatch(/\+\d점/);
  });
});
