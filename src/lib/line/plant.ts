/**
 * 통합 라인 전체 (순수 로직): 크레인 게임 → 상자(로트) → 컨베이어 → 검사 로봇 → 칸/불량함
 *   - 뽑는 동안에도 상자·컨베이어·로봇이 같이 돈다 (파이프라인)
 *   - 게임이 끝나면 채우던 상자를 마감해 보내고, 라인이 다 비면 끝(finished)
 *   - 점수 = 검사를 통과해 진열대로 간 인형 점수 합 (불량함은 0점)
 */
import { type Notice, noticeFor } from "../crane/display";
import { type GameInput, type GameState, createGame, stepGame } from "../crane/game";
import { type Defect, PRIZES } from "../crane/prizes";
import { type BoxLine, addDoll, closeFilling, createBoxLine, stepBoxes, takeDoll, unloading } from "./boxes";
import { type Bin, type InspectorState, createInspector, stepInspector } from "./inspector";

export const DEFECT_RATE = 0.2;
const MAX_STEP = 1 / 60;
const MAX_FRAME_DT = 0.1; // 탭을 비웠다 돌아와도 순간이동하지 않게

export const DEFECT_LABEL: Record<Defect | "unknown", string> = { none: "정상", eye: "눈 빠짐", tear: "찢김", unknown: "판별 불가" };
export const BIN_LABEL: Record<Bin, string> = {
  common: `${PRIZES.common.rarity} 칸`,
  uncommon: `${PRIZES.uncommon.rarity} 칸`,
  rare: `${PRIZES.rare.rarity} 칸`,
  reject: "불량함",
};

export interface PlantState {
  time: number;
  game: GameState;
  boxes: BoxLine;
  inspector: InspectorState;
  closed: boolean; // 게임 끝에 채우던 상자를 마감했는지
  finished: boolean;
  notice: (Notice & { seq: number }) | null;
}

export function createPlant(seed: number): PlantState {
  return {
    time: 0,
    game: createGame(seed, DEFECT_RATE),
    boxes: createBoxLine(),
    inspector: createInspector((seed ^ 0x9e3779b9) >>> 0),
    closed: false,
    finished: false,
    notice: null,
  };
}

export function shippedScore(p: PlantState): number {
  const b = p.inspector.bins;
  return b.common.length * PRIZES.common.points + b.uncommon.length * PRIZES.uncommon.points + b.rare.length * PRIZES.rare.points;
}

function substep(p: PlantState, dt: number, input: GameInput): PlantState {
  const game = stepGame(p.game, dt, input);
  let boxes = p.boxes;
  let notice: Notice | null = null;

  for (const e of game.events) {
    if (e.type !== "delivered") continue;
    boxes = addDoll(boxes, { id: e.id, kind: game.kinds[e.id], defect: game.defects[e.id] });
    const lot = boxes.boxes.find((b) => b.items.some((d) => d.id === e.id))!.lot;
    notice = { tone: "good", text: `📦 L-${lot} 상자에 담았어요: ${PRIZES[game.kinds[e.id]].name}` };
  }
  if (!notice) {
    const crane = noticeFor(game.events.filter((e) => e.type !== "delivered"), game.kinds);
    if (crane?.tone === "bad") notice = crane;
  }

  let closed = p.closed;
  if (game.over && !closed) {
    boxes = closeFilling(boxes);
    closed = true;
  }
  boxes = stepBoxes(boxes, dt);

  const front = unloading(boxes)?.items[0] ?? null;
  const r = stepInspector(p.inspector, dt, front);
  if (r.took) boxes = takeDoll(boxes).line;
  const inspector = r.state;

  if (inspector.records.length > p.inspector.records.length) {
    const rec = inspector.records[inspector.records.length - 1];
    const name = PRIZES[rec.doll.kind].name;
    const pts = rec.bin === "reject" ? "" : ` +${PRIZES[rec.bin].points}점`;
    notice = {
      tone: rec.bin === "reject" ? "bad" : "good",
      text: `L-${rec.doll.lot} ${name} → 📷 ${DEFECT_LABEL[rec.result.defect]} → ${BIN_LABEL[rec.bin]}${pts}`,
    };
  }

  const finished =
    closed && boxes.boxes.length === 0 && inspector.phase === "wait" && !inspector.held && !inspector.picking;
  return {
    time: p.time + dt,
    game,
    boxes,
    inspector,
    closed,
    finished,
    notice: notice ? { ...notice, seq: (p.notice?.seq ?? 0) + 1 } : p.notice,
  };
}

/** dt 초 진행 (1/60초 이하로 나눠서). 집기 입력은 첫 조각에만 */
export function stepPlant(p: PlantState, dt: number, input: GameInput): PlantState {
  if (p.finished) return p;
  const n = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-9));
  for (let i = 0; i < n; i++) p = substep(p, dt / n, i === 0 ? input : { dir: input.dir, drop: false });
  return p;
}

/** 화면에서 realDt 초가 흘렀을 때: 최대 0.1초, 게임이 끝난 뒤(정산 대기)에만 배속 */
export function runPlant(p: PlantState, realDt: number, input: GameInput, speed: 1 | 2 | 4): PlantState {
  const dt = Math.min(realDt, MAX_FRAME_DT) * (p.game.over ? speed : 1);
  if (!(dt > 0)) return p;
  return stepPlant(p, dt, input);
}
