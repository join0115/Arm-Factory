/**
 * 랭킹 서버 연결의 '순서와 판단' (순수 로직, 가짜 서버로 테스트).
 * 실제 Supabase 호출은 lib/supabase/backend.ts 가 LineBackend 모양으로 감싸서 넘긴다.
 */
import { MAX_SCORE } from "../crane/game";
import { type GameRow, cleanNickname, rowProblems } from "./score";

export const RANK_LIMIT = 10;

export interface RankRow {
  nickname: string;
  best: number;
  plays: number;
}

/** 서버가 해 줄 일 (실패하면 오류를 던짐) */
export interface LineBackend {
  currentUserId(): Promise<string | null>;
  signInGuest(): Promise<string>;
  saveNickname(userId: string, nickname: string): Promise<void>;
  insertGame(row: GameRow): Promise<void>;
  topScores(limit: number): Promise<unknown>;
}

export type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

const KEEP = " 이 브라우저에는 기록이 남아요.";

/** 서버·네트워크 오류 → 쉬운 말 (모든 안내에 '브라우저엔 남음'을 붙임) */
export function friendlyError(err: unknown): string {
  const e = (typeof err === "object" && err !== null ? err : {}) as { code?: unknown; message?: unknown };
  const code = typeof e.code === "string" ? e.code : "";
  const msg = typeof e.message === "string" ? e.message : "";
  let text = "서버에 저장하지 못했어요.";
  if (/anonymous/i.test(msg) || code === "anonymous_provider_disabled")
    text = "게스트 로그인이 꺼져 있어요 (Supabase 설정에서 Allow anonymous sign-ins 를 켜 주세요).";
  else if (code === "P0001" || msg.includes("너무 빨리")) text = "판 저장은 30초에 한 번만 돼요. 잠시 뒤에 다시 해 주세요.";
  else if (code === "23514") text = "점수 규칙에 맞지 않아 서버가 거절했어요.";
  else if (code === "42501") text = "저장 권한이 없어요. 새로고침 후 다시 해 주세요.";
  else if (code === "23503") text = "닉네임이 먼저 저장돼야 해요. 닉네임을 다시 저장해 주세요.";
  else if (err instanceof TypeError || /fetch|network/i.test(msg)) text = "서버에 연결하지 못했어요.";
  return text + KEEP;
}

/** 로그인이 안 돼 있으면 게스트 로그인, 그다음 닉네임 저장 */
export async function ensureGuest(b: LineBackend, rawNickname: string): Promise<Result<{ userId: string }>> {
  const nickname = cleanNickname(rawNickname);
  if (!nickname) return { ok: false, message: "닉네임은 2~12자로 정해 주세요." };
  try {
    const userId = (await b.currentUserId()) ?? (await b.signInGuest());
    await b.saveNickname(userId, nickname);
    return { ok: true, userId };
  } catch (err) {
    return { ok: false, message: friendlyError(err) };
  }
}

/** 끝난 판 저장: 서버 규칙에 안 맞으면 보내지 않음 */
export async function saveGame(b: LineBackend, row: GameRow): Promise<Result> {
  const problems = rowProblems(row);
  if (problems.length) return { ok: false, message: `저장하지 않았어요: ${problems[0]}` };
  try {
    await b.insertGame(row);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: friendlyError(err) };
  }
}

const whole = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isInteger(v)) return v;
  if (typeof v === "string" && /^\d+$/.test(v)) return Number(v); // bigint 는 문자열로 올 수 있음
  return null;
};

/** 서버에서 온 랭킹을 그대로 믿지 않고 모양 확인 (이상한 줄은 버림), 최대 10줄 */
export function cleanRanking(raw: unknown): RankRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: RankRow[] = [];
  for (const r of raw) {
    if (typeof r !== "object" || r === null) continue;
    const { nickname, best, plays } = r as Record<string, unknown>;
    const b = whole(best), p = whole(plays);
    if (typeof nickname !== "string" || !cleanNickname(nickname)) continue;
    if (b === null || b < 0 || b > MAX_SCORE || p === null || p < 1) continue;
    rows.push({ nickname, best: b, plays: p });
  }
  return rows.slice(0, RANK_LIMIT);
}

/** 상위 10명 불러오기 */
export async function loadRanking(b: LineBackend): Promise<Result<{ rows: RankRow[] }>> {
  try {
    return { ok: true, rows: cleanRanking(await b.topScores(RANK_LIMIT)) };
  } catch {
    return { ok: false, message: "랭킹을 불러오지 못했어요. 잠시 뒤 새로고침해 주세요." };
  }
}
