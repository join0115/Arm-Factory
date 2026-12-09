/**
 * /crane 시뮬레이터 화면의 상태 칩 (화면과 무관한 순수 함수). 칩 모양·크레인 단계 이름은 /line 과 같이 씀.
 */
import type { ArcadeState } from "./arcade";
import type { CranePhase } from "./crane";
import { SORT_PHASES } from "./display";
import { ATTEMPTS } from "./game";

export interface ChipData {
  id: string;
  name: string;
  value: string;
  tone?: "ok" | "ng" | "muted";
}

export const CRANE_LABEL: Record<CranePhase, string> = { ready: "대기", drop: "하강", close: "집기", lift: "상승", carry: "운반", release: "놓기" };

export function craneChips(a: ArcadeState): { chips: ChipData[]; summary: string } {
  const { game, sorter, chute } = a;
  const used = ATTEMPTS - game.attemptsLeft;
  const waiting = chute.length + sorter.queue.length;
  const sorting = waiting > 0 || sorter.held !== null || sorter.phase !== "wait";
  const run = !game.over ? "진행 중" : sorting ? "정리 중" : "끝";
  const step = SORT_PHASES.find((p) => p.id === sorter.phase)?.label ?? sorter.phase;
  const cycle = sorter.cycleTimes.at(-1);
  const shelved = sorter.shelves.common.length + sorter.shelves.uncommon.length + sorter.shelves.rare.length;

  const chips: ChipData[] = [
    { id: "run", name: "운전", value: run, tone: run === "끝" ? "muted" : "ok" },
    { id: "crane", name: "크레인", value: `시도 ${used}/${ATTEMPTS} · ${CRANE_LABEL[game.crane.phase]}` },
    { id: "score", name: "점수", value: `${game.score}점` },
    { id: "robot", name: "정리 로봇", value: cycle === undefined ? step : `${step} · 사이클 ${cycle.toFixed(1)}s` },
    { id: "shelf", name: "진열", value: `${shelved}개 · 기다림 ${waiting}`, tone: "muted" },
  ];
  const summary = `운전 ${run}, 크레인 시도 ${used}/${ATTEMPTS}, 점수 ${game.score}점, 정리 로봇 ${step}, 진열 ${shelved}개`;
  return { chips, summary };
}
