/**
 * 공장 셀: 컨베이어 + 가상 카메라 + 로봇팔 상태 머신을 묶어 dt 만큼 한 걸음씩 진행 (순수 로직)
 *
 * 로봇팔 상태 머신:
 *   대기(홈) → 접근(PTP, 집기 위) → 하강(LIN) → 집기(그리퍼 닫힘, 부품을 벨트에서 꺼냄 → 벨트 재가동)
 *   → 상승(LIN) → 이동(PTP, 판정에 따라 정상/불량 상자 위) → 놓기(그리퍼 열림) → 복귀(PTP, 홈) → 대기
 * 모든 이동은 2주차 궤적 계획(compileProgram: PTP·LIN·사다리꼴, 바닥·관절 제한 미리 검사)을 그대로 쓰고,
 * 고정 위치 사이 경로라서 공장을 만들 때 한 번만 계산·검사한다 (불가능하면 만들지 않음).
 */
import {
  type Joints,
  type Vec2,
  DEFAULT_ARM as ARM,
  PHI_DOWN,
  inverseKinematics,
  jointPositions,
} from "../robotics/kinematics";
import {
  type Compiled,
  type Gripper,
  type MotionType,
  type PlayState,
  DEFAULT_LIMITS,
  advance,
  compileProgram,
  describeFailure,
  poseAt,
} from "../robotics/program";
import { DEFAULT_LINE, type LineState, type Part, createLine, partAtSensor, pickAtSensor, stepLine } from "./line";
import { type CameraConfig, DEFAULT_CAMERA, type Image, type InspectResult, type Verdict, captureImage, inspect } from "./vision";

export type Phase = "wait" | "approach" | "descend" | "grip" | "lift" | "move" | "release" | "return";

/** 그리퍼 끝 고정 위치 (월드 m, 그리퍼는 모두 수직 아래) */
export const POSES = {
  home: { x: 0.1, y: 0.35 }, // 높고 안전한 대기 자리
  abovePick: { x: DEFAULT_LINE.sensorX, y: 0.21 }, // 센서 위 15cm
  pick: { x: DEFAULT_LINE.sensorX, y: DEFAULT_LINE.beltY + DEFAULT_LINE.partSize / 2 }, // 부품 중심 높이
  aboveOk: { x: -0.3, y: 0.2 },
  aboveNg: { x: -0.45, y: 0.2 },
} satisfies Record<string, Vec2>;
type PoseName = keyof typeof POSES;

export const GRIP_TIME = 0.3; // 그리퍼 닫히는 시간 (s)
export const RELEASE_TIME = 0.3;
const LIN_SPEED = 50; // 부품 근처 직선 이동은 천천히 (%)

export interface Binned {
  part: Part; // 정답 포함 (채점용)
  verdict: Verdict; // 비전 판정
}

export interface CellState {
  phase: Phase;
  q: Joints;
  gripper: Gripper;
  held: Binned | null;
  motion: { prog: Compiled; play: PlayState } | null;
  timer: number;
  cycleStart: number;
}

export interface FactoryState {
  time: number;
  line: LineState;
  camRng: number;
  camera: CameraConfig;
  inspections: Record<number, { verdict: Verdict; fill: number; hue: number }>;
  lastShot: { partId: number; image: Image; result: InspectResult } | null; // 화면 표시용 마지막 촬영
  cell: CellState;
  poses: Record<PoseName, Joints>;
  motions: Motions;
  bins: { ok: Binned[]; ng: Binned[] };
  stats: { processed: number; misjudged: number; cycleTimes: number[] };
}

interface Motions {
  approach: Compiled;
  descend: Compiled;
  lift: Compiled;
  moveOk: Compiled;
  moveNg: Compiled;
  returnOk: Compiled;
  returnNg: Compiled;
}

// ── 고정 위치·경로 미리 계산 ───────────────────────

/**
 * 고정 위치의 관절 각도: 그리퍼 수직 자세의 두 해(팔꿈치 위/아래 굽힘) 중 **팔꿈치가 더 높은 해**.
 * '홈에 가까운 해'로 고르면 왼쪽 상자 위에서 팔이 바닥에 눕고 손목이 180° 접혔다 (스크린샷 2).
 */
function solvePoses(): Record<PoseName, Joints> {
  const solve = (name: PoseName): Joints => {
    const sols = (["up", "down"] as const)
      .map((b) => inverseKinematics(ARM, { ...POSES[name], phi: PHI_DOWN }, b))
      .filter((r): r is { ok: true; q: Joints } => r.ok);
    if (sols.length === 0) throw new Error(`공장 위치 '${name}' 에 그리퍼를 수직으로 둘 수 없어요`);
    const elbowY = (q: Joints) => jointPositions(ARM, q)[1].y;
    return sols.reduce((best, r) => (elbowY(r.q) > elbowY(best.q) ? r : best)).q;
  };
  return {
    home: solve("home"),
    abovePick: solve("abovePick"),
    pick: solve("pick"),
    aboveOk: solve("aboveOk"),
    aboveNg: solve("aboveNg"),
  };
}

function plan(from: Joints, to: Joints, motion: MotionType, speed = 100): Compiled {
  const points = [{ id: "cell", q: to, motion, speed, gripper: "open" as const }];
  const r = compileProgram(ARM, from, points, DEFAULT_LIMITS, false);
  if (!r.ok) throw new Error(`공장 경로를 만들 수 없어요: ${describeFailure(r, points)}`);
  return r.program;
}

const endOf = (p: Compiled): Joints => poseAt(p, { seg: 0, t: p.segments[0].duration }).q;

function planMotions(P: Record<PoseName, Joints>): Motions {
  const approach = plan(P.home, P.abovePick, "PTP");
  const descend = plan(endOf(approach), P.pick, "LIN", LIN_SPEED);
  const lift = plan(endOf(descend), P.abovePick, "LIN", LIN_SPEED);
  const moveOk = plan(endOf(lift), P.aboveOk, "PTP");
  const moveNg = plan(endOf(lift), P.aboveNg, "PTP");
  return {
    approach,
    descend,
    lift,
    moveOk,
    moveNg,
    returnOk: plan(endOf(moveOk), P.home, "PTP"),
    returnNg: plan(endOf(moveNg), P.home, "PTP"),
  };
}

export function createFactory(seed: number, camera: CameraConfig = DEFAULT_CAMERA): FactoryState {
  const poses = solvePoses();
  return {
    time: 0,
    line: createLine(seed),
    camRng: (seed ^ 0x9e3779b9) >>> 0 || 1,
    camera: { ...camera }, // 복사: 기본 설정 객체를 같이 쓰지 않게
    inspections: {},
    lastShot: null,
    cell: { phase: "wait", q: poses.home, gripper: "open", held: null, motion: null, timer: 0, cycleStart: 0 },
    poses,
    motions: planMotions(poses),
    bins: { ok: [], ng: [] },
    stats: { processed: 0, misjudged: 0, cycleTimes: [] },
  };
}

/** 카메라 잡음 바꾸기 — 다음 촬영부터 적용, 이미 검사한 결과는 그대로 */
export function setCameraNoise(state: FactoryState, noise: number): FactoryState {
  return { ...state, camera: { ...state.camera, noise } };
}

// ── 한 걸음 ─────────────────────────────────────

const truthOf = (p: Part): Verdict => (p.defect === "none" ? "ok" : p.defect);

export function stepFactory(state: FactoryState, dt: number): FactoryState {
  const time = state.time + dt;
  let line = stepLine(state.line, dt, DEFAULT_LINE);

  // 가상 카메라: 카메라 아래를 지난 부품을 한 번씩 촬영·검사 (판정은 이미지로만)
  let { camRng, inspections, lastShot } = state;
  for (const p of line.parts) {
    if (p.x > DEFAULT_LINE.cameraX || inspections[p.id]) continue;
    const shot = captureImage(p, camRng, state.camera);
    camRng = shot.rng;
    const result = inspect(shot.image);
    inspections = { ...inspections, [p.id]: { verdict: result.verdict, fill: result.fill, hue: result.hue } };
    lastShot = { partId: p.id, image: shot.image, result };
  }

  let cell = state.cell;
  let { bins, stats } = state;
  const M = state.motions;
  const move = (prog: Compiled, phase: Phase): CellState => ({ ...cell, phase, motion: { prog, play: { seg: 0, t: 0 } } });

  switch (cell.phase) {
    case "wait": {
      const p = partAtSensor(line, DEFAULT_LINE);
      if (p && inspections[p.id]) cell = { ...move(M.approach, "approach"), cycleStart: time };
      break;
    }
    case "grip": {
      const timer = cell.timer + dt;
      if (timer < GRIP_TIME) {
        cell = { ...cell, timer };
        break;
      }
      // 부품을 벨트에서 꺼냄 → 센서가 비어 벨트 재가동
      const r = pickAtSensor(line, DEFAULT_LINE);
      line = r.state;
      const held = r.part ? { part: r.part, verdict: inspections[r.part.id]?.verdict ?? "chipped" } : null;
      cell = { ...move(M.lift, "lift"), held };
      break;
    }
    case "release": {
      const timer = cell.timer + dt;
      if (timer < RELEASE_TIME) {
        cell = { ...cell, timer };
        break;
      }
      const held = cell.held;
      if (held) {
        bins = held.verdict === "ok" ? { ...bins, ok: [...bins.ok, held] } : { ...bins, ng: [...bins.ng, held] };
        stats = {
          processed: stats.processed + 1,
          misjudged: stats.misjudged + (held.verdict === truthOf(held.part) ? 0 : 1),
          cycleTimes: [...stats.cycleTimes, time - cell.cycleStart],
        };
      }
      const back = held?.verdict === "ok" || !held ? M.returnOk : M.returnNg;
      cell = { ...move(back, "return"), held: null };
      break;
    }
    default: {
      // 이동 단계: 미리 계산한 경로를 따라감
      const mo = cell.motion!;
      const r = advance(mo.prog, mo.play, dt, { loop: false, stepMode: false });
      const q = poseAt(mo.prog, r.state).q;
      cell = { ...cell, q, motion: { prog: mo.prog, play: r.state } };
      if (!r.done) break;
      if (cell.phase === "approach") cell = move(M.descend, "descend");
      else if (cell.phase === "descend") cell = { ...cell, phase: "grip", motion: null, timer: 0, gripper: "closed" };
      else if (cell.phase === "lift") cell = move(cell.held?.verdict === "ok" ? M.moveOk : M.moveNg, "move");
      else if (cell.phase === "move") cell = { ...cell, phase: "release", motion: null, timer: 0, gripper: "open" };
      else if (cell.phase === "return") cell = { ...cell, phase: "wait", motion: null };
    }
  }

  return { ...state, time, line, camRng, inspections, lastShot, cell, bins, stats };
}

// ── 화면 한 프레임 ─────────────────────────────────

const MAX_FRAME_DT = 0.1; // 탭을 비웠다 돌아오면 한 프레임 간격이 몇 초 → 순간이동하지 않게 상한
const MAX_STEP = 1 / 60; // 계산 한 번의 최대 시간 (배속이 커도 이 간격으로 잘게)

/** 화면에서 realDt 초가 흘렀을 때: 배속만큼 시뮬레이션 시간을 진행 (1/60초 이하로 나눠서) */
export function runFactory(state: FactoryState, realDt: number, speed: number): FactoryState {
  const total = Math.min(realDt, MAX_FRAME_DT) * speed;
  if (!(total > 0)) return state;
  const n = Math.ceil(total / MAX_STEP - 1e-9);
  let s = state;
  for (let i = 0; i < n; i++) s = stepFactory(s, total / n);
  return s;
}
