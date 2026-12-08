/**
 * 로봇팔 정리 셀: 크레인 출구 받침대에 떨어진 인형을 집어 희귀도별 진열대 칸에 놓는다 (순수 로직)
 *
 *   대기(홈) → 접근(PTP, 받침대 위) → 하강(LIN) → 집기 → 상승(LIN) → 이동(PTP, 그 종류 칸 위) → 놓기 → 복귀(PTP) → 대기
 * 3주차 공장 셀과 같은 방식: 고정 위치는 팔꿈치가 높은 수직 자세(solveDown), 경로는 만들 때 한 번 계산·검사(planMove).
 * 인형 크기가 종류마다 달라 집는 높이·하강/상승 경로도 종류마다 따로 둔다.
 * 받침대에 여러 개가 쌓이면 온 순서대로 처리한다.
 */
import type { Joints, Vec2 } from "../robotics/kinematics";
import { endOf, planMove, solveDown } from "../robotics/cell";
import { type Compiled, type Gripper, type PlayState, advance, poseAt } from "../robotics/program";
import { type DollKind, PRIZES } from "./prizes";

export type SortPhase = "wait" | "approach" | "descend" | "grip" | "lift" | "move" | "release" | "return";

const KINDS: DollKind[] = ["common", "uncommon", "rare"];

export const TRAY: Vec2 = { x: 0.3, y: 0.03 }; // 출구 아래 받침대 (윗면)
export const SHELF_X: Record<DollKind, number> = { common: -0.2, uncommon: -0.32, rare: -0.44 }; // 진열대 칸 중심
const SHELF_DROP_Y = 0.2; // 칸 위 놓는 높이
const HOME: Vec2 = { x: 0.1, y: 0.35 };
const ABOVE_PICK: Vec2 = { x: TRAY.x, y: 0.21 };
const LIN_SPEED = 50;
export const GRIP_TIME = 0.3;
export const RELEASE_TIME = 0.3;
const MAX_STEP = 1 / 60;

export interface SortItem {
  id: number;
  kind: DollKind;
}

export interface SorterState {
  time: number;
  phase: SortPhase;
  q: Joints;
  gripper: Gripper;
  held: SortItem | null;
  queue: SortItem[]; // 받침대에서 기다리는 인형 (온 순서)
  shelves: Record<DollKind, SortItem[]>;
  motion: { name: string; play: PlayState } | null;
  timer: number;
  cycleStart: number;
  cycleTimes: number[];
  poses: Record<string, { target: Vec2; q: Joints }>;
  motions: Record<string, Compiled>;
}

function buildCell() {
  const targets: Record<string, Vec2> = { home: HOME, abovePick: ABOVE_PICK };
  for (const k of KINDS) {
    targets[`pick_${k}`] = { x: TRAY.x, y: TRAY.y + PRIZES[k].h / 2 };
    targets[`shelf_${k}`] = { x: SHELF_X[k], y: SHELF_DROP_Y };
  }
  const poses = Object.fromEntries(
    Object.entries(targets).map(([name, target]) => [name, { target, q: solveDown(target, `정리 ${name}`) }]),
  );
  const motions: Record<string, Compiled> = { approach: planMove(poses.home.q, poses.abovePick.q, "PTP") };
  for (const k of KINDS) {
    motions[`descend_${k}`] = planMove(endOf(motions.approach), poses[`pick_${k}`].q, "LIN", LIN_SPEED);
    motions[`lift_${k}`] = planMove(endOf(motions[`descend_${k}`]), poses.abovePick.q, "LIN", LIN_SPEED);
    motions[`move_${k}`] = planMove(endOf(motions[`lift_${k}`]), poses[`shelf_${k}`].q, "PTP");
    motions[`return_${k}`] = planMove(endOf(motions[`move_${k}`]), poses.home.q, "PTP");
  }
  return { poses, motions };
}

export function createSorter(): SorterState {
  const { poses, motions } = buildCell();
  return {
    time: 0,
    phase: "wait",
    q: poses.home.q,
    gripper: "open",
    held: null,
    queue: [],
    shelves: { common: [], uncommon: [], rare: [] },
    motion: null,
    timer: 0,
    cycleStart: 0,
    cycleTimes: [],
    poses,
    motions,
  };
}

/** 크레인 출구로 나온 인형이 받침대에 도착 */
export function enqueue(s: SorterState, item: SortItem): SorterState {
  return { ...s, queue: [...s.queue, item] };
}

function substep(s: SorterState, dt: number): SorterState {
  const time = s.time + dt;
  const go = (name: string, phase: SortPhase): SorterState => ({ ...s, time, phase, motion: { name, play: { seg: 0, t: 0 } } });

  switch (s.phase) {
    case "wait":
      return s.queue.length ? { ...go("approach", "approach"), cycleStart: time } : { ...s, time };
    case "grip": {
      const timer = s.timer + dt;
      if (timer < GRIP_TIME) return { ...s, time, timer };
      const [held, ...queue] = s.queue; // 받침대에서 들어 올림
      return { ...go(`lift_${held.kind}`, "lift"), held, queue };
    }
    case "release": {
      const timer = s.timer + dt;
      if (timer < RELEASE_TIME) return { ...s, time, timer };
      const held = s.held!;
      return {
        ...go(`return_${held.kind}`, "return"),
        held: null,
        shelves: { ...s.shelves, [held.kind]: [...s.shelves[held.kind], held] },
        cycleTimes: [...s.cycleTimes, time - s.cycleStart],
      };
    }
    default: {
      const mo = s.motion!;
      const prog = s.motions[mo.name];
      const r = advance(prog, mo.play, dt, { loop: false, stepMode: false });
      const next: SorterState = { ...s, time, q: poseAt(prog, r.state).q, motion: { name: mo.name, play: r.state } };
      if (!r.done) return next;
      const at = { ...s, ...next };
      switch (s.phase) {
        case "approach":
          return { ...at, phase: "descend", motion: { name: `descend_${s.queue[0].kind}`, play: { seg: 0, t: 0 } } };
        case "descend":
          return { ...at, phase: "grip", motion: null, timer: 0, gripper: "closed" };
        case "lift":
          return { ...at, phase: "move", motion: { name: `move_${s.held!.kind}`, play: { seg: 0, t: 0 } } };
        case "move":
          return { ...at, phase: "release", motion: null, timer: 0, gripper: "open" };
        default:
          return { ...at, phase: "wait", motion: null };
      }
    }
  }
}

/** dt 초 진행 (1/60초 이하로 나눠서 — 큰 시간 간격에도 단계를 건너뛰지 않음) */
export function stepSorter(s: SorterState, dt: number): SorterState {
  const n = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-9));
  for (let i = 0; i < n; i++) s = substep(s, dt / n);
  return s;
}
