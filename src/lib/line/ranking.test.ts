import { describe, expect, it } from "vitest";
import { type LineBackend, type RankRow, cleanRanking, ensureGuest, friendlyError, loadRanking, saveGame } from "./ranking";
import type { GameRow } from "./score";

const ROW: GameRow = { attempts: 10, score: 9, passed_common: 1, passed_uncommon: 1, passed_rare: 1, rejected: 2 };

/** 가짜 서버: 부른 순서를 기록, fail 에 넣은 단계는 오류를 던짐 */
function fake(opts: { user?: string | null; fail?: Partial<Record<keyof LineBackend, unknown>> } = {}) {
  const calls: string[] = [];
  let user = opts.user ?? null;
  const step = <T,>(name: keyof LineBackend, value: () => T) => async () => {
    calls.push(name);
    if (opts.fail?.[name] !== undefined) throw opts.fail[name];
    return value();
  };
  const backend: LineBackend = {
    currentUserId: step("currentUserId", () => user),
    signInGuest: step("signInGuest", () => (user = "guest-1")),
    saveNickname: async (id, nick) => {
      await step("saveNickname", () => undefined)();
      calls.push(`  ${id}:${nick}`);
    },
    insertGame: async (row) => {
      await step("insertGame", () => undefined)();
      calls.push(`  점수 ${row.score}`);
    },
    topScores: step("topScores", () => [] as unknown[]),
  };
  return { backend, calls };
}

describe("ensureGuest — 게스트 로그인 + 닉네임", () => {
  it("처음: 게스트 로그인 → 닉네임 저장", async () => {
    const { backend, calls } = fake();
    expect(await ensureGuest(backend, "원근")).toEqual({ ok: true, userId: "guest-1" });
    expect(calls).toEqual(["currentUserId", "signInGuest", "saveNickname", "  guest-1:원근"]);
  });

  it("이미 로그인돼 있으면 다시 로그인하지 않음", async () => {
    const { backend, calls } = fake({ user: "u-9" });
    expect(await ensureGuest(backend, "원근")).toEqual({ ok: true, userId: "u-9" });
    expect(calls).not.toContain("signInGuest");
  });

  it("닉네임 규칙 위반이면 서버를 부르지 않음", async () => {
    const { backend, calls } = fake();
    const r = await ensureGuest(backend, "a");
    expect(r.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("게스트 로그인이 꺼져 있으면 설정 안내", async () => {
    const { backend } = fake({ fail: { signInGuest: { message: "Anonymous sign-ins are disabled", code: "anonymous_provider_disabled" } } });
    const r = await ensureGuest(backend, "원근");
    expect(r).toEqual({ ok: false, message: expect.stringContaining("게스트 로그인") });
  });
});

describe("saveGame — 판 저장", () => {
  it("규칙에 맞으면 서버에 저장", async () => {
    const { backend, calls } = fake({ user: "u-1" });
    expect(await saveGame(backend, ROW)).toEqual({ ok: true });
    expect(calls).toEqual(["insertGame", "  점수 9"]);
  });

  it("서버 규칙에 안 맞는 줄은 보내지 않음", async () => {
    const { backend, calls } = fake({ user: "u-1" });
    const r = await saveGame(backend, { ...ROW, score: 10 });
    expect(r.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("30초 안에 또 저장 → 서버 오류를 쉬운 말로", async () => {
    const { backend } = fake({ fail: { insertGame: { code: "P0001", message: "너무 빨리 저장했어요. 잠시 뒤에 다시 시도하세요." } } });
    expect(await saveGame(backend, ROW)).toEqual({ ok: false, message: expect.stringContaining("30초") });
  });
});

describe("friendlyError — 서버 오류 → 쉬운 말", () => {
  it.each([
    [{ code: "23514", message: 'violates check constraint "games_score_range"' }, "규칙"],
    [{ code: "P0001", message: "너무 빨리 저장했어요" }, "30초"],
    [{ code: "42501", message: "new row violates row-level security policy" }, "권한"],
    [{ code: "23503", message: "violates foreign key constraint" }, "닉네임"],
    [new TypeError("Failed to fetch"), "연결"],
    [{ message: "Anonymous sign-ins are disabled" }, "게스트 로그인"],
    ["알 수 없는 것", "저장하지 못했어요"],
  ])("%o → '%s' 포함", (err, word) => {
    expect(friendlyError(err)).toContain(word);
  });

  it("어떤 오류든 '브라우저에는 남아요' 안내를 붙임 (기록이 사라진 게 아님을 알림)", () => {
    expect(friendlyError(new TypeError("Failed to fetch"))).toContain("이 브라우저에는 기록이 남아요");
  });
});

describe("cleanRanking — 서버에서 온 랭킹 확인", () => {
  it("모양이 맞는 줄만, 순서 유지, 최대 10줄", () => {
    const good = (i: number): RankRow => ({ nickname: `플레이어${i}`, best: 50 - i, plays: 1 });
    const raw: unknown[] = [
      good(1),
      { nickname: "점수이상", best: 99, plays: 1 },
      { nickname: 3, best: 1, plays: 1 },
      null,
      { nickname: "판수이상", best: 1, plays: "두 판" },
      ...Array.from({ length: 12 }, (_, i) => good(i + 2)),
    ];
    const r = cleanRanking(raw);
    expect(r).toHaveLength(10);
    expect(r[0]).toEqual(good(1));
    expect(r.map((x) => x.nickname)).not.toContain("점수이상");
  });

  it("배열이 아니면 빈 목록", () => {
    expect(cleanRanking(null)).toEqual([]);
    expect(cleanRanking({ rows: [] })).toEqual([]);
  });

  it("판 수는 bigint 라 문자열로 올 수도 있음: 숫자 모양 문자열은 숫자로", () => {
    expect(cleanRanking([{ nickname: "원근", best: 9, plays: "12" }])).toEqual([{ nickname: "원근", best: 9, plays: 12 }]);
  });
});

describe("loadRanking — 상위 10명 불러오기", () => {
  it("성공: 서버 결과를 확인해서 돌려줌 (이상한 줄은 버림)", async () => {
    const { backend } = fake();
    backend.topScores = async () => [{ nickname: "원근", best: 19, plays: 3 }, { nickname: "x", best: 1, plays: 1 }];
    expect(await loadRanking(backend)).toEqual({ ok: true, rows: [{ nickname: "원근", best: 19, plays: 3 }] });
  });

  it("실패: 저장 안내가 아니라 '랭킹을 불러오지 못했어요' 안내", async () => {
    const { backend } = fake({ fail: { topScores: new TypeError("Failed to fetch") } });
    const r = await loadRanking(backend);
    expect(r).toEqual({ ok: false, message: expect.stringContaining("랭킹을 불러오지 못했어요") });
    expect(r.ok === false && r.message).not.toContain("저장");
  });
});
