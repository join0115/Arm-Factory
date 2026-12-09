/**
 * /line 시뮬레이터 화면의 상태 칩·공정 단계·검사 결과 칸 (화면과 무관한 순수 함수)
 */
import type { CranePhase } from "../crane/crane";
import { ATTEMPTS } from "../crane/game";
import { boxStatus } from "./boxes";
import { type InspectPhase, binFor } from "./inspector";
import { type PlantState, shippedScore } from "./plant";
import type { LineSummary } from "./stats";

export const INSPECT_STEPS: { id: InspectPhase; label: string }[] = [
  { id: "wait", label: "대기" },
  { id: "approach", label: "접근" },
  { id: "descend", label: "하강" },
  { id: "grip", label: "집기" },
  { id: "lift", label: "상승" },
  { id: "show", label: "카메라로" },
  { id: "shoot", label: "📷 촬영" },
  { id: "move", label: "분류 이동" },
  { id: "release", label: "놓기" },
  { id: "return", label: "복귀" },
];

const CRANE_LABEL: Record<CranePhase, string> = { ready: "대기", drop: "하강", close: "집기", lift: "상승", carry: "운반", release: "놓기" };
const BOX_LABEL = { filling: "채우는 중", moving: "이동 중", waiting: "대기", unloading: "하역 중" } as const;

export interface ChipData {
  id: string;
  name: string;
  value: string;
  tone?: "ok" | "ng" | "muted";
}

export function lineChips(p: PlantState, s: LineSummary): { chips: ChipData[]; summary: string } {
  const { game, inspector, boxes } = p;
  const used = ATTEMPTS - game.attemptsLeft;
  const front = boxes.boxes[0];
  const step = INSPECT_STEPS.find((x) => x.id === inspector.phase)?.label ?? inspector.phase;
  const cycle = inspector.cycleTimes.at(-1);
  const shot = inspector.lastShot;
  const verdict = inspector.phase === "shoot" ? "촬영 중" : shot ? (binFor(shot.result) === "reject" ? "NG" : "OK") : "준비";
  const score = shippedScore(p);
  const yieldText = s.yieldRate === null ? "—" : `${Math.round(s.yieldRate * 100)}%`;

  const chips: ChipData[] = [
    { id: "run", name: "운전", value: p.finished ? "끝" : "진행 중", tone: p.finished ? "muted" : "ok" },
    { id: "crane", name: "크레인", value: `시도 ${used}/${ATTEMPTS} · ${CRANE_LABEL[game.crane.phase]}` },
    { id: "box", name: "상자", value: front ? `L-${front.lot} · ${BOX_LABEL[boxStatus(boxes, front)]}` : "없음" },
    { id: "robot", name: "로봇", value: cycle === undefined ? step : `${step} · 사이클 ${cycle.toFixed(1)}s` },
    { id: "vision", name: "비전", value: verdict, tone: verdict === "OK" ? "ok" : verdict === "NG" ? "ng" : undefined },
    { id: "score", name: "출하", value: `${score}점 · 수율 ${yieldText}`, tone: "muted" },
  ];
  const summary = `운전 ${chips[0].value}, 크레인 시도 ${used}/${ATTEMPTS}, 검사 로봇 ${step}, 비전 ${verdict}, 출하 점수 ${score}점`;
  return { chips, summary };
}

/** 이번 판 검사 결과 10칸: 칸에 놓인 순서대로 ok/ng, 나머지는 빈칸 (로봇 손에 있는 인형은 아직 빈칸) */
export function resultCells(p: PlantState): ("ok" | "ng" | "")[] {
  const held = p.inspector.held;
  const recs = p.inspector.records.filter((r) => !(held && r.doll.id === held.id));
  const out: ("ok" | "ng" | "")[] = recs.slice(0, ATTEMPTS).map((r) => (r.bin === "reject" ? "ng" : "ok"));
  while (out.length < ATTEMPTS) out.push("");
  return out;
}
