/**
 * 라인 실적 (화면 카드용 순수 계산). 정답(인형 정보)은 여기서 채점에만 쓴다.
 */
import { type BoxStatus, boxStatus } from "./boxes";
import type { PlantState } from "./plant";

export interface LotSummary {
  lot: number;
  total: number;
  shipped: number;
  rejected: number;
  status: BoxStatus | "done";
}

export interface LineSummary {
  shipped: number; // 진열대로 간 수 (출하)
  rejected: number; // 불량함
  escaped: number; // 실제 불량인데 통과 (유출)
  falseReject: number; // 실제 정상인데 불량함 (정상 폐기)
  misjudged: number; // 종류나 불량을 틀린 수
  accuracy: number | null;
  yieldRate: number | null; // 수율 = 출하 ÷ 검사
  perMinute: number; // 분당 검사 수
  lots: LotSummary[];
}

export function summarizeLine(p: PlantState): LineSummary {
  const held = p.inspector.held;
  // 기록은 촬영 직후 생기지만 칸에 놓이는 건 그 뒤: 로봇 손에 있는 동안은 '든 것'으로만 세고 실적엔 아직 넣지 않음
  const all = p.inspector.records;
  const inHand = held !== null && all.length > 0 && all[all.length - 1].doll.id === held.id;
  const recs = inHand ? all.slice(0, -1) : all;
  const shipped = recs.filter((r) => r.bin !== "reject").length;
  const n = recs.length;

  const lotNums = new Set<number>([...recs.map((r) => r.doll.lot), ...p.boxes.boxes.map((b) => b.lot)]);
  if (held) lotNums.add(held.lot);
  const lots = [...lotNums]
    .sort((a, b) => a - b)
    .map((lot): LotSummary => {
      const mine = recs.filter((r) => r.doll.lot === lot);
      const box = p.boxes.boxes.find((b) => b.lot === lot);
      const ship = mine.filter((r) => r.bin !== "reject").length;
      return {
        lot,
        total: mine.length + (box?.items.length ?? 0) + (held?.lot === lot ? 1 : 0),
        shipped: ship,
        rejected: mine.length - ship,
        status: box ? boxStatus(p.boxes, box) : held?.lot === lot ? "unloading" : "done",
      };
    });

  return {
    shipped,
    rejected: n - shipped,
    escaped: recs.filter((r) => r.doll.defect !== "none" && r.bin !== "reject").length,
    falseReject: recs.filter((r) => r.doll.defect === "none" && r.bin === "reject").length,
    misjudged: recs.filter((r) => !r.correct).length,
    accuracy: n ? recs.filter((r) => r.correct).length / n : null,
    yieldRate: n ? shipped / n : null,
    perMinute: p.time > 0 ? n / (p.time / 60) : 0,
    lots,
  };
}
