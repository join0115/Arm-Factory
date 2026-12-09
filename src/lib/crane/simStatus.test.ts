import { describe, expect, it } from "vitest";
import { createArcade } from "./arcade";
import { ATTEMPTS } from "./game";
import { craneChips } from "./simStatus";

const base = createArcade(1);

describe("인형뽑기 시뮬레이터 상태 칩", () => {
  it("처음: 운전 중, 시도 0/10 · 대기, 점수 0, 정리 로봇 대기, 진열 0", () => {
    const { chips, summary } = craneChips(base);
    expect(chips.map((c) => c.id)).toEqual(["run", "crane", "score", "robot", "shelf"]);
    expect(chips.map((c) => c.value)).toEqual(["진행 중", `시도 0/${ATTEMPTS} · 대기`, "0점", "대기", "0개 · 기다림 0"]);
    expect(summary).toContain("점수 0점");
  });

  it("시도 수·점수·크레인 단계·로봇 단계와 사이클·진열·기다림이 상태를 따라감", () => {
    const a = {
      ...base,
      game: { ...base.game, attemptsLeft: ATTEMPTS - 3, score: 7, crane: { ...base.game.crane, phase: "carry" as const } },
      chute: [{ id: 1, kind: "rare" as const, t: 0.1 }],
      sorter: {
        ...base.sorter,
        phase: "move" as const,
        cycleTimes: [5.234],
        queue: [{ id: 2, kind: "common" as const }],
        shelves: { common: [{ id: 3, kind: "common" as const }], uncommon: [], rare: [{ id: 4, kind: "rare" as const }] },
      },
    };
    const v = Object.fromEntries(craneChips(a).chips.map((c) => [c.id, c.value]));
    expect(v.crane).toBe(`시도 3/${ATTEMPTS} · 운반`);
    expect(v.score).toBe("7점");
    expect(v.robot).toBe("이동 · 사이클 5.2s");
    expect(v.shelf).toBe("2개 · 기다림 2");
  });

  it("판이 끝나고 정리도 끝나면 '끝'", () => {
    const a = { ...base, game: { ...base.game, over: true } };
    const run = craneChips(a).chips[0];
    expect(run).toMatchObject({ value: "끝", tone: "muted" });
    const busy = craneChips({ ...a, chute: [{ id: 1, kind: "common", t: 0 }] }).chips[0];
    expect(busy.value).toBe("정리 중");
  });
});
