/**
 * 통합 라인 브라우저 기록 (순수 로직): 키가 없거나 서버 연결이 안 될 때도 내 기록은 남게.
 * 닉네임도 여기 기억해 두고 서버 저장 때 씀.
 */
import { MAX_SCORE } from "../crane/game";
import { type GameRow, cleanNickname } from "./score";

export const LINE_RECORD_KEY = "arm-factory:line:v1";

export interface LineRecord {
  best: number; // 최고 출하 점수
  plays: number;
  shipped: number; // 지금까지 출하(검사 통과)한 인형 수
  rejected: number; // 지금까지 불량함
  nickname: string | null;
}

export const EMPTY_LINE_RECORD: LineRecord = Object.freeze({
  best: 0,
  plays: 0,
  shipped: 0,
  rejected: 0,
  nickname: null,
}) as LineRecord;

export function addLineGame(r: LineRecord, g: GameRow): LineRecord {
  return {
    ...r,
    best: Math.max(r.best, g.score),
    plays: r.plays + 1,
    shipped: r.shipped + g.passed_common + g.passed_uncommon + g.passed_rare,
    rejected: r.rejected + g.rejected,
  };
}

/** 규칙에 맞는 닉네임만 반영 (안 맞으면 그대로) */
export function withNickname(r: LineRecord, raw: string): LineRecord {
  const nickname = cleanNickname(raw);
  return nickname ? { ...r, nickname } : r;
}

export function serializeLineRecord(r: LineRecord): string {
  return JSON.stringify({ v: 1, ...r });
}

const count = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;

/** 읽기: 없으면 빈 기록, 형식이 깨졌으면 빈 기록 + corrupt (프로그램이 멈추지 않게) */
export function parseLineRecord(raw: string | null): { record: LineRecord; corrupt: boolean } {
  if (raw === null) return { record: EMPTY_LINE_RECORD, corrupt: false };
  try {
    const d = JSON.parse(raw);
    const nickOk = d?.nickname === null || (typeof d?.nickname === "string" && cleanNickname(d.nickname) === d.nickname);
    if (
      d?.v === 1 &&
      count(d.best) && d.best <= MAX_SCORE &&
      count(d.plays) &&
      count(d.shipped) &&
      count(d.rejected) &&
      nickOk
    ) {
      return {
        record: { best: d.best, plays: d.plays, shipped: d.shipped, rejected: d.rejected, nickname: d.nickname },
        corrupt: false,
      };
    }
  } catch {
    // 아래로
  }
  return { record: EMPTY_LINE_RECORD, corrupt: true };
}
