/**
 * 공장 화면 표시용 계산 (그리기와 무관한 순수 함수)
 */
import type { FactoryState, Phase } from "./factory";
import { DEFAULT_LINE } from "./line";

/** 상태 머신 8단계 — 화면의 '로봇 상태' 카드 순서 */
export const PHASES: { id: Phase; label: string; desc: string }[] = [
  { id: "wait", label: "대기", desc: "센서에 검사 끝난 부품이 멈출 때까지 홈에서 기다려요." },
  { id: "approach", label: "접근", desc: "집는 위치 15cm 위로 관절 이동(PTP)해요." },
  { id: "descend", label: "하강", desc: "부품까지 그리퍼를 똑바로 내려요(직선 LIN)." },
  { id: "grip", label: "집기", desc: "그리퍼를 닫아 부품을 잡아요. 센서가 비면 벨트가 다시 움직여요." },
  { id: "lift", label: "상승", desc: "부품을 든 채 똑바로 올려요(직선 LIN)." },
  { id: "move", label: "이동", desc: "검사 판정에 따라 정상 또는 불량 상자 위로 옮겨요(PTP)." },
  { id: "release", label: "놓기", desc: "그리퍼를 열어 상자에 떨어뜨려요." },
  { id: "return", label: "복귀", desc: "다음 부품을 위해 홈으로 돌아가요(PTP)." },
];

export function phaseIndex(phase: Phase): number {
  return PHASES.findIndex((p) => p.id === phase);
}

/** [x1, y1, x2, y2] — 픽셀 격자 좌표 (픽셀 (x, y) 는 x..x+1, y..y+1 칸) */
export type Segment = [number, number, number, number];

/** 마스크(부품으로 본 픽셀)와 그 밖이 맞닿는 변들 = 덩어리 테두리 */
export function maskOutline(mask: boolean[], width: number, height: number): Segment[] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x];
  const segs: Segment[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!on(x, y)) continue;
      if (!on(x, y - 1)) segs.push([x, y, x + 1, y]);
      if (!on(x, y + 1)) segs.push([x, y + 1, x + 1, y + 1]);
      if (!on(x - 1, y)) segs.push([x, y, x, y + 1]);
      if (!on(x + 1, y)) segs.push([x + 1, y, x + 1, y + 1]);
    }
  }
  return segs;
}

export interface Summary {
  processed: number;
  ok: number; // 정상 상자
  ng: number; // 불량 상자
  misjudged: number;
  falseReject: number; // 정상품을 불량 상자로 (아깝지만 안전한 실수)
  escaped: number; // 불량품을 정상 상자로 (위험한 실수)
  accuracy: number | null; // 아직 처리한 게 없으면 null
  avgCycle: number | null; // 초
  perMinute: number; // 분당 처리량
  waiting: number; // 벨트 위 부품 수
  spawnInterval: number; // 투입 간격 (초)
  bottleneck: boolean; // 로봇 사이클 > 투입 간격 → 부품이 쌓임
}

/** 집계 카드 숫자 */
export function summarize(fs: FactoryState): Summary {
  const all = [...fs.bins.ok, ...fs.bins.ng];
  const processed = all.length;
  const falseReject = all.filter((b) => b.part.defect === "none" && b.verdict !== "ok").length;
  const escaped = all.filter((b) => b.part.defect !== "none" && b.verdict === "ok").length;
  const c = fs.stats.cycleTimes;
  const avgCycle = c.length ? c.reduce((a, b) => a + b, 0) / c.length : null;
  return {
    processed,
    ok: fs.bins.ok.length,
    ng: fs.bins.ng.length,
    misjudged: fs.stats.misjudged,
    falseReject,
    escaped,
    accuracy: processed ? 1 - fs.stats.misjudged / processed : null,
    avgCycle,
    perMinute: fs.time > 0 ? processed / (fs.time / 60) : 0,
    waiting: fs.line.parts.length,
    spawnInterval: DEFAULT_LINE.spawnInterval,
    bottleneck: avgCycle !== null && avgCycle > DEFAULT_LINE.spawnInterval,
  };
}
