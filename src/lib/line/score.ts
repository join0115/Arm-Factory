/**
 * 서버(Supabase games 표)에 저장할 한 판 (순수 로직).
 * 규칙은 supabase/schema.sql 과 같아야 함: 서버가 최종 검사하지만, 보내기 전에 미리 걸러 이상한 값을 보내지 않는다.
 */
import { ATTEMPTS, MAX_SCORE } from "../crane/game";
import { PRIZES } from "../crane/prizes";
import { type PlantState, shippedScore } from "./plant";

export interface GameRow {
  attempts: number;
  score: number;
  passed_common: number; // 검사 통과(진열대) 인형 수
  passed_uncommon: number;
  passed_rare: number;
  rejected: number; // 불량함 (0점)
}

const NICK_MIN = 2;
const NICK_MAX = 12;

/** 끝난 판 → 저장할 한 줄. 아직 안 끝났으면 null */
export function toGameRow(p: PlantState): GameRow | null {
  if (!p.finished) return null;
  const b = p.inspector.bins;
  return {
    attempts: ATTEMPTS,
    score: shippedScore(p),
    passed_common: b.common.length,
    passed_uncommon: b.uncommon.length,
    passed_rare: b.rare.length,
    rejected: b.reject.length,
  };
}

/** 서버 규칙 위반 목록 (빈 배열 = 저장 가능) */
export function rowProblems(r: GameRow): string[] {
  const problems: string[] = [];
  const counts = [r.passed_common, r.passed_uncommon, r.passed_rare, r.rejected];
  if (r.attempts !== ATTEMPTS) problems.push(`시도 수는 ${ATTEMPTS}번이어야 해요`);
  if (!Number.isInteger(r.score) || r.score < 0 || r.score > MAX_SCORE) problems.push(`점수는 0~${MAX_SCORE}점이어야 해요`);
  if (counts.some((n) => !Number.isInteger(n) || n < 0)) problems.push("인형 수는 0 이상의 정수여야 해요");
  if (counts.reduce((a, n) => a + n, 0) > ATTEMPTS) problems.push(`통과 + 불량함 합계는 ${ATTEMPTS}개 이하여야 해요`);
  const expected =
    r.passed_common * PRIZES.common.points + r.passed_uncommon * PRIZES.uncommon.points + r.passed_rare * PRIZES.rare.points;
  if (r.score !== expected) problems.push("점수가 통과한 인형 점수 합과 달라요");
  return problems;
}

/** 닉네임: 앞뒤 공백을 지우고 2~12자(한글·이모지도 1자), 조작 문자 금지. 안 되면 null */
export function cleanNickname(raw: string): string | null {
  const s = raw.trim();
  if (/\p{Cc}/u.test(s)) return null; // 줄바꿈·탭·NUL 등
  const len = [...s].length; // 서버 char_length 와 같은 셈 (글자 단위)
  return len >= NICK_MIN && len <= NICK_MAX ? s : null;
}
