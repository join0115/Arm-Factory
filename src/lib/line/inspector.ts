/**
 * 검사 로봇 (순수 로직): 하역 칸 상자에서 인형을 집어 위를 보는 카메라에 보여 주고,
 * **카메라 판정에 따라** 진열대 칸이나 불량함에 놓는다.
 *
 *   대기 → 접근(PTP) → 하강(LIN) → 집기(상자에서 빠짐) → 상승(LIN) → 카메라 위(PTP) → 촬영(멈춤)
 *        → 이동(PTP, 판정한 칸) → 놓기 → 복귀(PTP) → 대기
 *
 * 목적지는 촬영 순간 inspectDoll(이미지) 결과로만 정한다. 인형의 정답(kind·defect)은 기록(correct)에만 쓴다.
 * 고정 위치·경로는 만들 때 한 번 계산·검사 (공장·정리 셀과 같은 방식: solveDown·planMove).
 */
import type { Joints, Vec2 } from "../robotics/kinematics";
import { endOf, planMove, solveDown } from "../robotics/cell";
import { type Compiled, type Gripper, type PlayState, advance, poseAt } from "../robotics/program";
import type { CameraConfig, Image } from "../factory/vision";
import { type DollKind, PRIZES } from "../crane/prizes";
import type { LineDoll } from "./boxes";
import { type DollInspection, LINE_CAMERA, captureDoll, inspectDoll, isCorrect } from "./dollVision";
import { BIN_DROP_Y, BIN_X, CAMERA, SHOW_Y, UNLOAD } from "./layout";

export type Bin = DollKind | "reject";
export type InspectPhase =
  | "wait" | "approach" | "descend" | "grip" | "lift" | "show" | "shoot" | "move" | "release" | "return";

const KINDS: DollKind[] = ["common", "uncommon", "rare"];
export const BINS: Bin[] = ["common", "uncommon", "rare", "reject"];
const HOME: Vec2 = { x: 0.1, y: 0.35 };
const ABOVE_PICK: Vec2 = { x: UNLOAD.x, y: 0.21 };
const LIN_SPEED = 50;
export const GRIP_TIME = 0.3;
export const RELEASE_TIME = 0.3;
export const SHOOT_TIME = 0.4; // 카메라 위에서 멈춰 찍는 시간
const MAX_STEP = 1 / 60;

/** 판정 → 칸: 정상이고 종류를 알면 그 종류 칸, 그 밖(불량·판별 불가)은 불량함 */
export function binFor(r: Pick<DollInspection, "kind" | "defect">): Bin {
  return r.defect === "none" && r.kind ? r.kind : "reject";
}

export interface ShotRecord {
  doll: LineDoll;
  result: Omit<DollInspection, "mask">;
  bin: Bin;
  correct: boolean; // 정답과 비교 (기록·실적용, 목적지 결정에는 안 씀)
  at: number;
}

export interface InspectorState {
  time: number;
  phase: InspectPhase;
  q: Joints;
  gripper: Gripper;
  picking: LineDoll | null; // 집으러 가는 인형 (아직 상자 안)
  held: LineDoll | null;
  target: Bin | null;
  lastShot: { doll: LineDoll; image: Image; result: DollInspection } | null;
  records: ShotRecord[];
  bins: Record<Bin, LineDoll[]>;
  rng: number;
  cam: CameraConfig;
  motion: { name: string; play: PlayState } | null;
  timer: number;
  cycleStart: number;
  cycleTimes: number[];
  poses: Record<string, { target: Vec2; q: Joints }>;
  motions: Record<string, Compiled>;
}

function buildCell() {
  const targets: Record<string, Vec2> = { home: HOME, abovePick: ABOVE_PICK, show: { x: CAMERA.x, y: SHOW_Y } };
  for (const k of KINDS) targets[`pick_${k}`] = { x: UNLOAD.x, y: UNLOAD.y + PRIZES[k].h / 2 };
  for (const b of BINS) targets[`bin_${b}`] = { x: BIN_X[b], y: BIN_DROP_Y };
  const poses = Object.fromEntries(
    Object.entries(targets).map(([name, target]) => [name, { target, q: solveDown(target, `검사 ${name}`) }]),
  );
  const motions: Record<string, Compiled> = {
    approach: planMove(poses.home.q, poses.abovePick.q, "PTP"),
    show: planMove(poses.abovePick.q, poses.show.q, "PTP"),
  };
  for (const k of KINDS) {
    motions[`descend_${k}`] = planMove(endOf(motions.approach), poses[`pick_${k}`].q, "LIN", LIN_SPEED);
    motions[`lift_${k}`] = planMove(endOf(motions[`descend_${k}`]), poses.abovePick.q, "LIN", LIN_SPEED);
  }
  for (const b of BINS) {
    motions[`move_${b}`] = planMove(endOf(motions.show), poses[`bin_${b}`].q, "PTP");
    motions[`return_${b}`] = planMove(endOf(motions[`move_${b}`]), poses.home.q, "PTP");
  }
  return { poses, motions };
}

export function createInspector(seed: number, cam: CameraConfig = LINE_CAMERA): InspectorState {
  const { poses, motions } = buildCell();
  return {
    time: 0,
    phase: "wait",
    q: poses.home.q,
    gripper: "open",
    picking: null,
    held: null,
    target: null,
    lastShot: null,
    records: [],
    bins: { common: [], uncommon: [], rare: [], reject: [] },
    rng: seed >>> 0 || 1,
    cam: { ...cam },
    motion: null,
    timer: 0,
    cycleStart: 0,
    cycleTimes: [],
    poses,
    motions,
  };
}

function substep(s: InspectorState, dt: number, front: LineDoll | null): { state: InspectorState; took: LineDoll | null } {
  const time = s.time + dt;
  const go = (name: string, phase: InspectPhase): InspectorState => ({ ...s, time, phase, motion: { name, play: { seg: 0, t: 0 } } });
  const done = (state: InspectorState) => ({ state, took: null });

  switch (s.phase) {
    case "wait":
      return done(front ? { ...go("approach", "approach"), picking: front, cycleStart: time } : { ...s, time });
    case "grip": {
      const timer = s.timer + dt;
      if (timer < GRIP_TIME) return done({ ...s, time, timer });
      const held = s.picking!; // 상자에서 들어 올림
      return { state: { ...go(`lift_${held.kind}`, "lift"), held, picking: null }, took: held };
    }
    case "shoot": {
      const timer = s.timer + dt;
      if (timer < SHOOT_TIME) return done({ ...s, time, timer });
      const held = s.held!;
      const shot = captureDoll(held, s.rng, s.cam);
      const result = inspectDoll(shot.image); // 이미지만 보고 판정
      const bin = binFor(result);
      const { mask: _mask, ...summary } = result;
      void _mask;
      const record: ShotRecord = { doll: held, result: summary, bin, correct: isCorrect(held, result), at: time };
      return done({
        ...go(`move_${bin}`, "move"),
        rng: shot.rng,
        target: bin,
        lastShot: { doll: held, image: shot.image, result },
        records: [...s.records, record],
      });
    }
    case "release": {
      const timer = s.timer + dt;
      if (timer < RELEASE_TIME) return done({ ...s, time, timer });
      const held = s.held!, bin = s.target!;
      return done({
        ...go(`return_${bin}`, "return"),
        held: null,
        bins: { ...s.bins, [bin]: [...s.bins[bin], held] },
        cycleTimes: [...s.cycleTimes, time - s.cycleStart],
      });
    }
    default: {
      const mo = s.motion!;
      const prog = s.motions[mo.name];
      const r = advance(prog, mo.play, dt, { loop: false, stepMode: false });
      const at: InspectorState = { ...s, time, q: poseAt(prog, r.state).q, motion: { name: mo.name, play: r.state } };
      if (!r.done) return done(at);
      const next = (name: string, phase: InspectPhase) => ({ ...at, phase, motion: { name, play: { seg: 0, t: 0 } } });
      switch (s.phase) {
        case "approach":
          return done(next(`descend_${s.picking!.kind}`, "descend"));
        case "descend":
          return done({ ...at, phase: "grip", motion: null, timer: 0, gripper: "closed" });
        case "lift":
          return done(next("show", "show"));
        case "show":
          return done({ ...at, phase: "shoot", motion: null, timer: 0 });
        case "move":
          return done({ ...at, phase: "release", motion: null, timer: 0, gripper: "open" });
        default:
          return done({ ...at, phase: "wait", motion: null, target: null });
      }
    }
  }
}

/**
 * dt 초 진행 (1/60초 이하로 나눠서). front: 하역 칸 상자의 맨 앞 인형 (없으면 null).
 * took: 이번에 상자에서 집어 든 인형 — 부르는 쪽(plant)이 상자에서 뺀다. 한 번 집으면 이번 호출에선 더 보지 않음.
 */
export function stepInspector(
  s: InspectorState,
  dt: number,
  front: LineDoll | null,
): { state: InspectorState; took: LineDoll | null } {
  const n = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-9));
  let took: LineDoll | null = null;
  for (let i = 0; i < n; i++) {
    const r = substep(s, dt / n, took ? null : front);
    s = r.state;
    if (r.took) took = r.took;
  }
  return { state: s, took };
}
