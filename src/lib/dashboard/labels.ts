/** 화면에 쓰는 글자 (순수 함수 — 테스트됨) */
import { type WaterfallStep } from "./chartData";
import { type ShiftConfig } from "./stops";

/** 폭포 막대 위 숫자 (분). 반올림해 0분인 손실은 숨김 — "−0" 대신 값은 마우스·표로 */
export function capLabel(seconds: number, kind: WaterfallStep["kind"]): string {
  const m = Math.round(seconds / 60);
  if (kind !== "loss") return String(m);
  return m === 0 ? "" : `−${m}`;
}

/** 조건을 한 줄로: "재보정 2시간 · 직선 50% · 시드 2026" */
export const cfgText = (c: ShiftConfig) =>
  `재보정 ${c.recalEvery === null ? "안 함" : `${c.recalEvery / 3600}시간`} · 직선 ${c.linSpeed}% · 시드 ${c.seed}`;

export const sameCfg = (a: ShiftConfig, b: ShiftConfig | null) =>
  b !== null && a.seed === b.seed && a.recalEvery === b.recalEvery && a.linSpeed === b.linSpeed;
