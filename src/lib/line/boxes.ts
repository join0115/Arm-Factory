/**
 * 상자(로트)와 컨베이어 (순수 로직)
 *   출구 아래 상자에 BOX_CAPACITY 개가 차면 닫혀서 컨베이어로 출발.
 *   새 빈 상자는 앞 상자가 출구 자리를 다 빠져나간 뒤(상자 폭만큼) 놓임 — 겹쳐 보이지 않게.
 *   그 전에 인형이 나오면 잃어버리지 않도록 바로 새 상자를 놓아 담음.
 *   닫힌 상자는 하역 칸으로 가고, 앞 상자와 BOX_GAP 간격을 지키며 멈춤 (버퍼).
 *   로봇은 하역 칸의 맨 앞 상자에서 넣은 순서대로 꺼내고, 빈 상자는 치움.
 */
import type { Defect, DollKind } from "../crane/prizes";
import { BOX_GAP, BOX_W, CONVEYOR_SPEED, FILL_X, UNLOAD } from "./layout";

export const BOX_CAPACITY = 1; // 원근님 결정(2026-12-09): 3개 → 1개, 뽑으면 바로 출발
const EPS = 1e-9;

export interface LineDoll {
  id: number;
  kind: DollKind;
  defect: Defect;
  lot: number;
}

export interface Box {
  lot: number;
  items: LineDoll[];
  x: number;
  closed: boolean;
}

/** boxes: 앞(하역 쪽)부터 순서대로. 채우는 상자(closed=false)는 항상 맨 뒤 */
export interface BoxLine {
  boxes: Box[];
  nextLot: number;
  refill: boolean; // 빈 상자를 다시 놓는지 (게임 끝 마감 뒤에는 false)
}

export type BoxStatus = "filling" | "moving" | "waiting" | "unloading";

const emptyBox = (lot: number): Box => ({ lot, items: [], x: FILL_X, closed: false });

export function createBoxLine(): BoxLine {
  return { boxes: [emptyBox(1)], nextLot: 2, refill: true };
}

export function addDoll(b: BoxLine, d: { id: number; kind: DollKind; defect: Defect }): BoxLine {
  let { boxes, nextLot } = b;
  if (!boxes.some((x) => !x.closed)) {
    boxes = [...boxes, emptyBox(nextLot)];
    nextLot += 1;
  }
  const last = boxes[boxes.length - 1];
  const filled: Box = { ...last, items: [...last.items, { ...d, lot: last.lot }] };
  boxes = [...boxes.slice(0, -1), filled];
  if (filled.items.length >= BOX_CAPACITY) boxes = [...boxes.slice(0, -1), { ...filled, closed: true }];
  return { ...b, boxes, nextLot };
}

/** 게임 끝: 채우던 상자에 인형이 있으면 닫아서 출발, 비었으면 치움 */
export function closeFilling(b: BoxLine): BoxLine {
  const boxes = b.boxes.flatMap((x) => (x.closed ? [x] : x.items.length ? [{ ...x, closed: true }] : []));
  return { ...b, boxes, refill: false };
}

/** 이 상자가 멈출 자리: 맨 앞이면 하역 칸, 아니면 앞 상자 뒤 BOX_GAP */
function targetX(frontX: number | null): number {
  return frontX === null ? UNLOAD.x : Math.max(UNLOAD.x, frontX + BOX_GAP);
}

export function stepBoxes(b: BoxLine, dt: number): BoxLine {
  let front: number | null = null;
  const boxes = b.boxes.map((box) => {
    if (!box.closed) return box;
    const x = Math.max(targetX(front), box.x - CONVEYOR_SPEED * dt);
    front = x;
    return x === box.x ? box : { ...box, x };
  });
  // 출구 자리가 비면(앞 상자가 상자 폭만큼 빠져나감) 새 빈 상자
  const cleared = boxes.every((x) => !x.closed || FILL_X - x.x >= BOX_W - EPS);
  if (b.refill && cleared && !boxes.some((x) => !x.closed)) return { ...b, boxes: [...boxes, emptyBox(b.nextLot)], nextLot: b.nextLot + 1 };
  return { ...b, boxes };
}

export function boxStatus(b: BoxLine, box: Box): BoxStatus {
  if (!box.closed) return "filling";
  const i = b.boxes.indexOf(box);
  if (i === 0 && Math.abs(box.x - UNLOAD.x) < EPS) return "unloading";
  const front = i > 0 && b.boxes[i - 1].closed ? b.boxes[i - 1].x : null;
  return Math.abs(box.x - targetX(front)) < EPS ? "waiting" : "moving";
}

/** 하역 칸에 도착해 있는 상자 (없으면 null) */
export function unloading(b: BoxLine): Box | null {
  const first = b.boxes[0];
  return first && boxStatus(b, first) === "unloading" ? first : null;
}

/** 하역 칸 상자에서 하나 꺼냄 (넣은 순서). 비면 상자를 치움 */
export function takeDoll(b: BoxLine): { line: BoxLine; doll: LineDoll | null } {
  const box = unloading(b);
  if (!box || box.items.length === 0) return { line: b, doll: null };
  const [doll, ...rest] = box.items;
  const boxes = rest.length ? [{ ...box, items: rest }, ...b.boxes.slice(1)] : b.boxes.slice(1);
  return { line: { ...b, boxes }, doll };
}

export function boxCount(b: BoxLine): number {
  return b.boxes.reduce((n, x) => n + x.items.length, 0);
}
