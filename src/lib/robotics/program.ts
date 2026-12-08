/**
 * 티칭 프로그램 — 저장한 포인트를 순서대로 재생 (화면과 무관한 순수 로직)
 *
 * 구간: 현재 위치 → P1 → P2 → … → Pn (반복이면 + Pn → P1, 이후 P1 → P2 부터 되풀이)
 * 각 구간의 이동 방식·속도는 **도착하는 포인트**의 설정을 따른다 (산업용 로봇 관례).
 * 그리퍼는 포인트에 **도착한 뒤** 그 포인트의 상태로 바뀐다.
 */
import { type ArmConfig, type Joints, type Vec2, aboveFloor, forwardKinematics, withinLimits } from "./kinematics";
import { type LinFail, type LinLimits, type LINPlan, planLIN, sampleLIN } from "./linear";
import { type JointLimits, type PTPPlan, planPTP, samplePTP } from "./trajectory";

export type MotionType = "PTP" | "LIN";
export type Gripper = "open" | "closed";

export interface TeachPoint {
  id: string;
  q: Joints; // 관절 각도로 저장 → 팔꿈치 위/아래 자세까지 정확히 기억
  motion: MotionType;
  speed: number; // 10~100 (%)
  gripper: Gripper;
}

export interface MotionLimits {
  joints: JointLimits;
  lin: Omit<LinLimits, "joints" | "maxStepRad">;
}

const D = Math.PI / 180;
export const DEFAULT_LIMITS: MotionLimits = {
  joints: { vMax: [90 * D, 120 * D, 180 * D], aMax: [180 * D, 240 * D, 360 * D] },
  lin: { v: 0.2, a: 0.5, w: 90 * D, alpha: 180 * D },
};

export const SPEED_MIN = 10;
export const SPEED_MAX = 100;

/**
 * 속도 % (산업용 로봇의 '오버라이드'): 속도 × k, 가속도 × k² → 같은 움직임을 슬로모션으로 튼 것과 같다.
 * 가속도까지 × k 로 하면 사다리꼴 시간 D/v + v/a 의 v/a 가 그대로라 50% 가 '2배 느림'이 되지 않는다.
 */
function scaled(lim: MotionLimits, pct: number): LinLimits {
  const k = pct / 100;
  const k2 = k * k;
  const j = lim.joints;
  return {
    v: lim.lin.v * k,
    a: lim.lin.a * k2,
    w: lim.lin.w * k,
    alpha: lim.lin.alpha * k2,
    joints: {
      vMax: j.vMax.map((v) => v * k) as Joints,
      aMax: j.aMax.map((a) => a * k2) as Joints,
    },
  };
}

interface SegmentBase {
  toIndex: number; // 도착하는 포인트 번호 (0 = P1)
  duration: number;
  fromGripper: Gripper;
  toGripper: Gripper;
}
export type Segment =
  | (SegmentBase & { motion: "PTP"; plan: PTPPlan })
  | (SegmentBase & { motion: "LIN"; plan: LINPlan });

export interface Compiled {
  segments: Segment[];
  pointCount: number;
}

export type CompileResult =
  | { ok: true; program: Compiled }
  | { ok: false; index: number; reason: LinFail; at: number }; // index: 막힌 구간이 도착하려던 포인트

const FLOOR_CHECK_STEP = 0.5 * D; // 관절이 0.5° 움직일 때마다 바닥 검사

/**
 * PTP 도중 바닥을 뚫는지: 관절마다 가속 구간 길이가 달라 관절 공간 직선도 아니므로 실제 계획을 시간으로 훑는다.
 * 뚫으면 그 시각의 비율(0~1), 아니면 null. (무작위 실험에서 약 0.5% 의 자세 쌍이 해당)
 */
function ptpFloorHit(arm: ArmConfig, plan: PTPPlan): number | null {
  const span = Math.max(...plan.to.map((v, i) => Math.abs(v - plan.from[i])));
  const steps = Math.max(1, Math.ceil(span / FLOOR_CHECK_STEP));
  for (let i = 1; i <= steps; i++) {
    if (!aboveFloor(arm, samplePTP(plan, (plan.duration * i) / steps).q)) return i / steps;
  }
  return null;
}

export function compileProgram(
  arm: ArmConfig,
  start: Joints,
  points: TeachPoint[],
  lim: MotionLimits,
  loop: boolean,
): CompileResult {
  const n = points.length;
  const order = points.map((_, i) => i);
  if (loop && n >= 2) order.push(0);

  const segments: Segment[] = [];
  let from = start;
  let gripper: Gripper = "open";
  for (const idx of order) {
    const p = points[idx];
    // 포인트 자체 검사 (저장소가 조작됐거나 팔 설정이 바뀐 경우)
    if (!withinLimits(arm, p.q)) return { ok: false, index: idx, reason: "joint_limit", at: 1 };
    if (!aboveFloor(arm, p.q)) return { ok: false, index: idx, reason: "floor", at: 1 };
    const l = scaled(lim, p.speed);
    let seg: Segment;
    if (p.motion === "LIN") {
      const r = planLIN(arm, from, forwardKinematics(arm, p.q), l);
      if (!r.ok) return { ok: false, index: idx, reason: r.reason, at: r.at };
      seg = { motion: "LIN", plan: r.plan, toIndex: idx, duration: r.plan.duration, fromGripper: gripper, toGripper: p.gripper };
      from = r.plan.to;
    } else {
      const plan = planPTP(from, p.q, l.joints);
      const hit = ptpFloorHit(arm, plan);
      if (hit !== null) return { ok: false, index: idx, reason: "floor", at: hit };
      seg = { motion: "PTP", plan, toIndex: idx, duration: plan.duration, fromGripper: gripper, toGripper: p.gripper };
      from = p.q;
    }
    segments.push(seg);
    gripper = p.gripper;
  }
  return { ok: true, program: { segments, pointCount: n } };
}

// ── 재생 ─────────────────────────────────────────

export interface PlayState {
  seg: number; // 지금 구간 번호
  t: number; // 구간 안의 시간 (s)
}

export interface PlayOptions {
  loop: boolean;
  stepMode: boolean; // 한 단계: 포인트에 도착하면 멈춤
}

/** 다음 구간 번호. 반복 구간(Pn → P1) 다음은 P1 → P2 (구간 1) */
function nextSegment(prog: Compiled, seg: number, loop: boolean): number | null {
  const last = prog.segments.length - 1;
  const hasLoop = prog.segments.length > prog.pointCount;
  if (seg < prog.pointCount - 1) return seg + 1;
  if (seg === prog.pointCount - 1) return loop && hasLoop ? seg + 1 : null;
  return seg === last ? 1 : null; // 반복 구간 끝
}

export function advance(
  prog: Compiled,
  state: PlayState,
  dt: number,
  opt: PlayOptions,
): { state: PlayState; done: boolean; arrived: boolean } {
  const segs = prog.segments;
  if (segs.length === 0) return { state, done: true, arrived: false };
  // 반복인데 한 바퀴 시간이 0 이면(모든 포인트가 같은 자리) 끝없이 돌기만 하므로 반복 없음으로 처리
  const cycle = segs.slice(1).reduce((s, g) => s + g.duration, 0);
  const loop = opt.loop && cycle > 0;

  let { seg, t } = state;
  let remain = dt;
  let arrived = false;

  // 이미 구간 끝에 멈춰 있으면(한 단계 후) 다음 구간에서 출발
  if (t >= segs[seg].duration) {
    const nx = nextSegment(prog, seg, loop);
    if (nx === null) return { state: { seg, t: segs[seg].duration }, done: true, arrived: false };
    seg = nx;
    t = 0;
  }

  for (;;) {
    const d = segs[seg].duration;
    if (t + remain < d) return { state: { seg, t: t + remain }, done: false, arrived };
    remain -= d - t;
    arrived = true;
    const nx = nextSegment(prog, seg, loop);
    if (opt.stepMode || nx === null) return { state: { seg, t: d }, done: nx === null, arrived };
    seg = nx;
    t = 0;
  }
}

/** 지금 그릴 관절 각도·관절 속도·그리퍼·향하는 포인트 */
export function poseAt(prog: Compiled, state: PlayState) {
  const s = prog.segments[state.seg];
  const { q, qd } = s.motion === "LIN" ? sampleLIN(s.plan, state.t) : samplePTP(s.plan, state.t);
  return { q, qd, gripper: state.t >= s.duration ? s.toGripper : s.fromGripper, target: s.toIndex };
}

// ── 저장/불러오기 ────────────────────────────────

export const STORAGE_KEY = "arm-factory:program:v1";

export function serializeProgram(points: TeachPoint[]): string {
  return JSON.stringify({ version: 1, points });
}

function isPoint(v: unknown): v is TeachPoint {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  return (
    typeof p.id === "string" &&
    Array.isArray(p.q) &&
    p.q.length === 3 &&
    p.q.every((x) => typeof x === "number" && Number.isFinite(x)) &&
    (p.motion === "PTP" || p.motion === "LIN") &&
    typeof p.speed === "number" &&
    Number.isFinite(p.speed) &&
    (p.gripper === "open" || p.gripper === "closed")
  );
}

/** 저장된 문자열 → 포인트 목록. 없으면 빈 목록, 깨졌으면 ok:false (화면은 빈 목록으로 시작하고 안내) */
export function parseProgram(raw: string | null): { ok: true; points: TeachPoint[] } | { ok: false } {
  if (raw === null) return { ok: true, points: [] };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return { ok: false };
  const d = data as { version?: unknown; points?: unknown };
  if (d.version !== 1 || !Array.isArray(d.points) || !d.points.every(isPoint)) return { ok: false };
  const points = (d.points as TeachPoint[]).map((p) => ({
    id: p.id,
    q: [p.q[0], p.q[1], p.q[2]] as Joints,
    motion: p.motion,
    speed: Math.min(SPEED_MAX, Math.max(SPEED_MIN, p.speed)),
    gripper: p.gripper,
  }));
  return { ok: true, points };
}

// ── 목록 편집 ────────────────────────────────────

/** i 번째 포인트를 위(-1)/아래(+1)로 한 칸. 끝에서는 그대로. 항상 새 배열 */
export function movePoint(points: TeachPoint[], i: number, dir: -1 | 1): TeachPoint[] {
  const next = [...points];
  const j = i + dir;
  if (j < 0 || j >= next.length) return next;
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// ── 재생 거부 안내 문장 ──────────────────────────

const REASON_TEXT: Record<LinFail, { path: string; point: string }> = {
  unreachable: { path: "팔이 닿지 않아요", point: "에 팔이 닿지 않아요" },
  joint_limit: { path: "관절 회전 범위를 넘어요", point: "는 관절 회전 범위 밖이에요" },
  floor: { path: "팔이 바닥에 닿아요", point: "는 팔이 바닥 아래로 내려가요" },
  jump: { path: "관절이 갑자기 크게 돌아야 해요 (특이점 근처)", point: "에서 관절이 갑자기 크게 돌아야 해요" },
};

/** 'P3' 뒤의 방향 조사: 숫자를 읽었을 때 받침이 있으면(영·삼·육·십) '으로', 아니면 '로' (일·칠·팔은 ㄹ 받침이라 '로') */
function toward(n: number): string {
  return [0, 3, 6].includes(n % 10) ? "으로" : "로";
}

export function describeFailure(f: { index: number; reason: LinFail; at: number }, points: TeachPoint[]): string {
  const n = f.index + 1;
  const text = REASON_TEXT[f.reason];
  if (f.at >= 1) return `P${n} 위치${text.point}`;
  const motion = points[f.index]?.motion === "LIN" ? "직선 이동" : "관절 이동";
  return `P${n}${toward(n)} 가는 ${motion} ${Math.round(f.at * 100)}% 지점에서 ${text.path}`;
}

// ── 캔버스 경로 미리보기 ──────────────────────────

export interface PreviewSegment {
  toIndex: number;
  motion: MotionType;
  ok: boolean; // false: 갈 수 없는 구간 → points 는 양 끝 두 점
  points: Vec2[]; // 그리퍼 끝점이 지나는 길 (월드 좌표)
}

const PREVIEW_SAMPLES = 40;

/**
 * 포인트 사이(P1→P2, …, 반복이면 Pn→P1)의 실제 경로. 재생과 같은 계산(compileProgram)을 구간마다 써서
 * 미리보기와 실제 움직임이 어긋나지 않게 한다. 막힌 구간이 있어도 나머지 구간은 그린다.
 */
export function previewPath(arm: ArmConfig, points: TeachPoint[], lim: MotionLimits, loop: boolean): PreviewSegment[] {
  const n = points.length;
  if (n < 2) return [];
  const order = points.map((_, i) => i).slice(1);
  if (loop) order.push(0);

  return order.map((idx) => {
    const prev = points[(idx - 1 + n) % n];
    const to = points[idx];
    const r = compileProgram(arm, prev.q, [to], lim, false);
    const end = (q: Joints) => {
      const p = forwardKinematics(arm, q);
      return { x: p.x, y: p.y };
    };
    if (!r.ok) return { toIndex: idx, motion: to.motion, ok: false, points: [end(prev.q), end(to.q)] };
    const prog = r.program;
    const d = prog.segments[0].duration;
    const pts = Array.from({ length: PREVIEW_SAMPLES + 1 }, (_, i) =>
      end(poseAt(prog, { seg: 0, t: (d * i) / PREVIEW_SAMPLES }).q),
    );
    return { toIndex: idx, motion: to.motion, ok: true, points: pts };
  });
}
