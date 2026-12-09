import { describe, expect, it } from "vitest";
import {
  EMPTY_LINE_RECORD,
  LINE_RECORD_KEY,
  type LineRecord,
  addLineGame,
  parseLineRecord,
  serializeLineRecord,
  withNickname,
} from "./localRecord";
import type { GameRow } from "./score";

const row = (score: number, c: number, u: number, r: number, rej: number): GameRow => ({
  attempts: 10,
  score,
  passed_common: c,
  passed_uncommon: u,
  passed_rare: r,
  rejected: rej,
});

describe("통합 라인 브라우저 기록", () => {
  it("저장 이름은 /crane 기록과 다름", () => {
    expect(LINE_RECORD_KEY).toBe("arm-factory:line:v1");
  });

  it("판을 더하면: 최고 점수는 큰 쪽, 판 수 +1, 출하·불량함 누적, 닉네임 유지", () => {
    let r: LineRecord = withNickname(EMPTY_LINE_RECORD, "원근");
    r = addLineGame(r, row(9, 1, 1, 1, 2));
    r = addLineGame(r, row(4, 1, 1, 0, 0));
    expect(r).toEqual({ best: 9, plays: 2, shipped: 5, rejected: 2, nickname: "원근" });
  });

  it("빈 기록은 바뀌지 않음 (얼려 둔 값)", () => {
    addLineGame(EMPTY_LINE_RECORD, row(9, 1, 1, 1, 2));
    expect(EMPTY_LINE_RECORD).toEqual({ best: 0, plays: 0, shipped: 0, rejected: 0, nickname: null });
  });

  it("닉네임은 규칙(2~12자)에 맞을 때만 바뀜, 앞뒤 공백 제거", () => {
    expect(withNickname(EMPTY_LINE_RECORD, "  원근  ").nickname).toBe("원근");
    expect(withNickname(withNickname(EMPTY_LINE_RECORD, "원근"), "a").nickname).toBe("원근");
  });

  it("저장 → 읽기 왕복하면 같은 기록", () => {
    const r = addLineGame(withNickname(EMPTY_LINE_RECORD, "🧸곰"), row(19, 2, 4, 1, 3));
    expect(parseLineRecord(serializeLineRecord(r))).toEqual({ record: r, corrupt: false });
  });

  it("저장된 게 없으면 빈 기록 (손상 아님)", () => {
    expect(parseLineRecord(null)).toEqual({ record: EMPTY_LINE_RECORD, corrupt: false });
  });

  it.each([
    ["JSON 아님", "{망가짐"],
    ["버전 다름", JSON.stringify({ v: 2, best: 1, plays: 1, shipped: 0, rejected: 0, nickname: null })],
    ["점수 50 초과", JSON.stringify({ v: 1, best: 99, plays: 1, shipped: 0, rejected: 0, nickname: null })],
    ["음수", JSON.stringify({ v: 1, best: 0, plays: -1, shipped: 0, rejected: 0, nickname: null })],
    ["정수 아님", JSON.stringify({ v: 1, best: 1.5, plays: 1, shipped: 0, rejected: 0, nickname: null })],
    ["닉네임 규칙 위반", JSON.stringify({ v: 1, best: 0, plays: 0, shipped: 0, rejected: 0, nickname: "a" })],
    ["칸 빠짐", JSON.stringify({ v: 1, best: 0, plays: 0 })],
  ])("%s → 빈 기록 + 손상 표시", (_, raw) => {
    expect(parseLineRecord(raw)).toEqual({ record: EMPTY_LINE_RECORD, corrupt: true });
  });
});
