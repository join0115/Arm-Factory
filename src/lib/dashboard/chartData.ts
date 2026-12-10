/**
 * 그래프용 데이터 (화면과 무관한 순수 함수 — 테스트됨).
 * 화면은 작업 공간이 보낸 요약(ShiftSummary)과 OEE 결과만 받음.
 */
import { type Oee } from "./oee";
import { type ShiftSummary } from "./runner";
import { type MinuteState } from "./shift";

export interface Segment {
  state: MinuteState;
  from: number; // 분
  to: number; // 분 (끝 포함 안 함)
}

/** 시간 흐름 막대: 1분 기록에서 같은 상태를 이어 붙임 */
export function timelineSegments(minutes: MinuteState[]): Segment[] {
  const out: Segment[] = [];
  minutes.forEach((state, m) => {
    const last = out.at(-1);
    if (last && last.state === state) last.to = m + 1;
    else out.push({ state, from: m, to: m + 1 });
  });
  return out;
}

export interface WaterfallStep {
  label: string;
  seconds: number;
  kind: "total" | "loss" | "result";
}

/** 손실 폭포: 근무 시간에서 손실을 하나씩 빼면 가치 있는 시간 (= 이상 사이클 × 바른 분류 수) */
export function waterfall(o: Oee): WaterfallStep[] {
  const loss = (k: Oee["losses"][number]["kind"]) => o.losses.find((l) => l.kind === k)?.seconds ?? 0;
  return [
    { label: "근무", seconds: o.shift, kind: "total" },
    { label: "점심 (계획 정지)", seconds: o.shift - o.planned, kind: "loss" },
    { label: "걸림", seconds: loss("jam"), kind: "loss" },
    { label: "재보정", seconds: loss("recal"), kind: "loss" },
    { label: "속도 손실", seconds: loss("speed"), kind: "loss" },
    { label: "부품 대기", seconds: loss("wait"), kind: "loss" },
    { label: "품질 손실", seconds: loss("quality"), kind: "loss" },
    { label: "가치 있는 시간", seconds: o.idealCycle * o.good, kind: "result" },
  ];
}

/** 시간대별 생산량 (쌓은 막대: 바른 분류 / 오분류) */
export const hourlyBars = (s: ShiftSummary) => s.hours.map((h, hour) => ({ hour, good: h.processed - h.missorted, missorted: h.missorted }));

/** 입고 불량 종류 (깨짐 · 색) */
export function defectMix(s: ShiftSummary): { kind: "chipped" | "color"; count: number }[] {
  const sum = (k: "chipped" | "color") => s.hours.reduce((a, h) => a + h[k], 0);
  return [
    { kind: "chipped", count: sum("chipped") },
    { kind: "color", count: sum("color") },
  ];
}

/** 축 눈금: 0부터 max 를 덮는, 약 count 칸에 가까운 1·2·5 × 10ⁿ 간격 */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  const r = raw / p; // 1 ~ 10
  const step = (r >= 7.07 ? 10 : r >= 3.16 ? 5 : r >= 1.41 ? 2 : 1) * p; // 가장 가까운 1·2·5 (d3 와 같은 기준)
  const n = Math.ceil(max / step - 1e-9);
  return Array.from({ length: n + 1 }, (_, i) => i * step);
}
