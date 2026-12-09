/**
 * /factory 시뮬레이터 화면의 상태 칩 (화면과 무관한 순수 함수)
 */
import type { ChipData } from "../crane/simStatus";
import { PHASES, summarize } from "./display";
import type { FactoryState } from "./factory";
import type { Verdict } from "./vision";

export const VERDICT_LABEL: Record<Verdict, string> = { ok: "정상", chipped: "깨짐", color: "색 불량" };

export function factoryChips(fs: FactoryState, running: boolean): { chips: ChipData[]; summary: string } {
  const s = summarize(fs);
  const run = running ? "가동 중" : fs.time > 0 ? "일시정지" : "준비";
  const acc = s.accuracy === null ? "—" : `${Math.round(s.accuracy * 100)}%`;
  const step = PHASES.find((p) => p.id === fs.cell.phase)?.label ?? fs.cell.phase;
  const cycle = fs.stats.cycleTimes.at(-1);
  const verdict = fs.lastShot?.result.verdict;

  const chips: ChipData[] = [
    { id: "run", name: "운전", value: run, tone: running ? "ok" : "muted" },
    { id: "done", name: "처리", value: `${s.processed}개 · 정확도 ${acc}` },
    { id: "robot", name: "로봇", value: cycle === undefined ? step : `${step} · 사이클 ${cycle.toFixed(1)}s` },
    { id: "vision", name: "비전", value: verdict ? VERDICT_LABEL[verdict] : "준비", tone: verdict ? (verdict === "ok" ? "ok" : "ng") : undefined },
    { id: "belt", name: "벨트", value: `${s.waiting}개${s.bottleneck ? " · 병목" : ""}`, tone: s.bottleneck ? "ng" : "muted" },
  ];
  const summary = `운전 ${run}, 처리 ${s.processed}개, 로봇 ${step}, 비전 ${chips[3].value}, 벨트 위 ${s.waiting}개`;
  return { chips, summary };
}
