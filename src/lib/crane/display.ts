/**
 * 인형뽑기 화면 표시용 계산 + 브라우저 기록 형식 (그리기와 무관한 순수 함수)
 */
import type { CraneEvent } from "./crane";
import { type DollKind, PRIZES } from "./prizes";
import type { SortPhase } from "./sorter";

export interface Notice {
  text: string;
  tone: "good" | "lucky" | "bad";
}

const ICON: Record<DollKind, string> = { common: "●", uncommon: "■", rare: "★" };
export const dollIcon = (k: DollKind) => ICON[k];

/** 이번 걸음의 크레인 사건 → 알림 문구 (알릴 것이 없으면 null) */
export function noticeFor(events: CraneEvent[], kinds: Record<number, DollKind>): Notice | null {
  const lucky = events.find((e) => e.type === "dropped" && e.into === "exit");
  const delivered = events.find((e) => e.type === "delivered");
  if (delivered) {
    const p = PRIZES[kinds[delivered.id]];
    return lucky
      ? { tone: "lucky", text: `미끄러졌지만 출구로 쏙! ${ICON[p.kind]} ${p.name} +${p.points}점` }
      : { tone: "good", text: `${ICON[p.kind]} ${p.name}을(를) 뽑았어요! +${p.points}점` };
  }
  const dropped = events.find((e) => e.type === "dropped");
  if (dropped) {
    const p = PRIZES[kinds[dropped.id]];
    return { tone: "bad", text: `${p.name}을(를) 옮기다 미끄러뜨렸어요. 희귀한 인형일수록 잘 미끄러져요.` };
  }
  if (events.some((e) => e.type === "missed")) {
    return { tone: "bad", text: "놓쳤어요. 인형 한가운데를 노릴수록 잘 잡혀요." };
  }
  return null;
}

/** 내가 뽑은 인형: 종류별 개수와 점수 합 */
export function inventory(caught: { id: number; kind: DollKind }[]) {
  const counts: Record<DollKind, number> = { common: 0, uncommon: 0, rare: 0 };
  for (const c of caught) counts[c.kind]++;
  const points = caught.reduce((sum, c) => sum + PRIZES[c.kind].points, 0);
  return { counts, points };
}

/** 정리 로봇 8단계 */
export const SORT_PHASES: { id: SortPhase; label: string; desc: string }[] = [
  { id: "wait", label: "대기", desc: "받침대에 인형이 올 때까지 기다려요." },
  { id: "approach", label: "접근", desc: "받침대 위로 관절 이동(PTP)해요." },
  { id: "descend", label: "하강", desc: "인형까지 그리퍼를 똑바로 내려요(직선 LIN)." },
  { id: "grip", label: "집기", desc: "그리퍼를 닫아 인형을 잡아요." },
  { id: "lift", label: "상승", desc: "인형을 든 채 똑바로 올려요(직선 LIN)." },
  { id: "move", label: "이동", desc: "인형 희귀도에 맞는 진열대 칸 위로 옮겨요(PTP)." },
  { id: "release", label: "놓기", desc: "그리퍼를 열어 칸에 내려놓아요." },
  { id: "return", label: "복귀", desc: "다음 인형을 위해 홈으로 돌아가요(PTP)." },
];

// ── 브라우저 기록 (Supabase 연결 전까지, 연결 후에도 키가 없으면 이걸 씀) ──

export const CRANE_RECORD_KEY = "arm-factory:crane:v1";

export interface CraneRecord {
  best: number;
  plays: number;
  collected: Record<DollKind, number>;
}

export const EMPTY_RECORD: CraneRecord = Object.freeze({
  best: 0,
  plays: 0,
  collected: Object.freeze({ common: 0, uncommon: 0, rare: 0 }),
}) as CraneRecord;

export function addGameToRecord(r: CraneRecord, score: number, caught: { id: number; kind: DollKind }[]): CraneRecord {
  const { counts } = inventory(caught);
  return {
    best: Math.max(r.best, score),
    plays: r.plays + 1,
    collected: {
      common: r.collected.common + counts.common,
      uncommon: r.collected.uncommon + counts.uncommon,
      rare: r.collected.rare + counts.rare,
    },
  };
}

export function serializeRecord(r: CraneRecord): string {
  return JSON.stringify({ v: 1, ...r });
}

const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** 저장된 글 → 기록. 없으면 빈 기록, 깨졌으면 빈 기록 + corrupt (프로그램이 멈추지 않게) */
export function parseRecord(raw: string | null): { record: CraneRecord; corrupt: boolean } {
  if (raw === null) return { record: EMPTY_RECORD, corrupt: false };
  try {
    const d = JSON.parse(raw);
    const c = d?.collected;
    if (d?.v === 1 && count(d.best) && count(d.plays) && c && count(c.common) && count(c.uncommon) && count(c.rare)) {
      return {
        record: { best: d.best, plays: d.plays, collected: { common: c.common, uncommon: c.uncommon, rare: c.rare } },
        corrupt: false,
      };
    }
  } catch {
    // 아래로
  }
  return { record: EMPTY_RECORD, corrupt: true };
}
