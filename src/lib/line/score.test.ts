import { describe, expect, it } from "vitest";
import { ATTEMPTS } from "../crane/game";
import { createPlant } from "./plant";
import { type GameRow, cleanNickname, rowProblems, toGameRow } from "./score";
import { playAll } from "./testPlayer";

const OK: GameRow = { attempts: 10, score: 9, passed_common: 1, passed_uncommon: 1, passed_rare: 1, rejected: 2 };

describe("toGameRow — 끝난 판 → 서버에 저장할 한 줄", () => {
  it("아직 안 끝난 판은 저장하지 않음 (null)", () => {
    expect(toGameRow(createPlant(1))).toBeNull();
  });

  it("실제 판 6개: 칸에 놓인 인형 수 그대로, 점수 = 출하 점수, 서버 규칙 전부 통과", () => {
    for (const seed of [1, 7, 11, 42, 99, 2026]) {
      const p = playAll(seed);
      const row = toGameRow(p)!;
      const b = p.inspector.bins;
      expect(row, `seed ${seed}`).toEqual({
        attempts: ATTEMPTS,
        score: b.common.length * 1 + b.uncommon.length * 3 + b.rare.length * 5,
        passed_common: b.common.length,
        passed_uncommon: b.uncommon.length,
        passed_rare: b.rare.length,
        rejected: b.reject.length,
      });
      expect(row.passed_common + row.passed_uncommon + row.passed_rare + row.rejected).toBe(p.game.caught.length);
      expect(rowProblems(row), `seed ${seed}`).toEqual([]);
    }
  });
});

describe("rowProblems — 서버(schema.sql)와 같은 규칙", () => {
  it("정상 줄은 문제 없음", () => {
    expect(rowProblems(OK)).toEqual([]);
  });

  it.each([
    ["시도 수가 10이 아님", { ...OK, attempts: 9 }],
    ["점수 범위 밖", { ...OK, score: 51, passed_rare: 10, passed_common: 0, passed_uncommon: 0, rejected: 0 }],
    ["음수", { ...OK, rejected: -1 }],
    ["정수가 아님", { ...OK, passed_common: 0.5 }],
    ["합계 10 초과 (불량함 포함)", { ...OK, rejected: 8 }],
    ["점수 계산이 안 맞음", { ...OK, score: 10 }],
  ])("%s → 문제 있음", (_, row) => {
    expect(rowProblems(row).length).toBeGreaterThan(0);
  });

  it("불량함은 0점: 통과 0개 + 불량함 10개 = 0점이 정상", () => {
    expect(rowProblems({ attempts: 10, score: 0, passed_common: 0, passed_uncommon: 0, passed_rare: 0, rejected: 10 })).toEqual([]);
  });
});

describe("cleanNickname — 닉네임 (서버: 앞뒤 공백 뺀 2~12자)", () => {
  it("앞뒤 공백을 지우고 돌려줌", () => {
    expect(cleanNickname("  원근  ")).toBe("원근");
  });

  it("2~12자만 통과, 한글·이모지도 한 글자로 셈", () => {
    expect(cleanNickname("a")).toBeNull();
    expect(cleanNickname("ab")).toBe("ab");
    expect(cleanNickname("가나다라마바사아자차카타")).toBe("가나다라마바사아자차카타"); // 12자
    expect(cleanNickname("가나다라마바사아자차카타파")).toBeNull(); // 13자
    expect(cleanNickname("🧸🧸🧸🧸🧸🧸🧸🧸🧸🧸🧸🧸")).not.toBeNull(); // 이모지 12개 (JS length 로는 24)
    expect(cleanNickname("   ")).toBeNull();
  });

  it("줄바꿈·탭 같은 보이지 않는 조작 문자는 거절", () => {
    expect(cleanNickname("ab\ncd")).toBeNull();
    expect(cleanNickname("ab\u0000cd")).toBeNull();
  });
});
