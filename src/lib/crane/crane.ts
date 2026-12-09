/**
 * 인형뽑기 크레인 물리 (화면과 무관한 순수 로직)
 *
 * 대차(trolley)가 천장 레일을 따라 좌우(x)·앞뒤(z)로 움직이고, 줄 끝의 집게가 진자처럼 매달려 있다
 * (5주차 3D: 앞뒤 추가 — 흔들림은 두 방향 독립 진자, 잡기는 평면 거리, 운반은 출구까지 직선).
 *   대기(사람이 ← → ↑ ↓ 로 이동) → 하강(인형 윗면 근처·바닥에서 멈춤) → 닫기(성공 확률로 판정)
 *   → 상승 → 출구로 자동 운반(2주차 사다리꼴 속도) → 놓기 → 대기
 * 집기 성공 확률은 인형 중심에서 어긋난 정도와 인형의 잡히기 쉬움(grip)으로 정하고,
 * 들고 있는 동안 집게가 많이 흔들리면 미끄러져 떨어질 수 있다.
 * 난수는 상태에 담긴 시드로만 → 같은 시드·같은 조작이면 항상 같은 결과.
 */
import { type Profile1D, sampleProfile, trapezoidProfile } from "../robotics/trajectory";
import { rand } from "../factory/line";

export interface PitItem {
  id: number;
  x: number; // 중심 x (m), 더미 바닥(y=0)에 놓여 있음
  z: number; // 중심 z (m, + 가 앞쪽)
  w: number; // 폭 (m)
  h: number; // 높이 (m)
  grip: number; // 잡히기 쉬움 0~1 (희귀한 인형일수록 낮음)
}

export interface CraneConfig {
  railY: number; // 레일(대차) 높이
  topY: number; // 집게를 끝까지 올렸을 때 집게 끝 높이
  railMin: number; // 대차 이동 범위 (왼쪽 끝 = 출구 위)
  railMax: number;
  exitX: number; // 출구 중심
  exitW: number; // 출구 폭 (출구 구멍은 exitW × exitW 정사각형)
  exitZ: number; // 출구 중심 z
  railZMin: number; // 대차 앞뒤 이동 범위
  railZMax: number;
  pitHalfDepth: number; // 인형 더미 앞뒤 반폭 (|z| ≤ 이 값)
  pitMin: number; // 인형 더미 범위
  pitMax: number;
  vMax: number; // 대차 최고 속도 (m/s)
  aMax: number; // 대차 가속도 (m/s²)
  dropSpeed: number; // 집게 내려가는 속도 (m/s)
  liftSpeed: number;
  closeTime: number; // 집게 닫히는 시간 (s)
  openTime: number;
  gripStrength: number; // 정중앙·grip 1 일 때 성공 확률
  slipAngle: number; // 잘 잡히는 인형(grip 1)이 미끄러지기 시작하는 흔들림 (rad)
  slipGripPower: number; // 기준 = slipAngle × grip^이 값 → 잘 안 잡히는(희귀) 인형일수록 조금만 흔들려도 미끄러짐
  slipRate: number; // 넘친 각도 1rad 당 초당 미끄러질 확률 비율
  damping: number; // 흔들림 감쇠 (1/s)
  g: number;
}

export const DEFAULT_CRANE: CraneConfig = {
  railY: 0.5,
  topY: 0.36,
  railMin: 0.42,
  railMax: 1.07,
  exitX: 0.42,
  exitW: 0.1,
  exitZ: 0,
  railZMin: -0.12,
  railZMax: 0.12,
  pitHalfDepth: 0.12,
  pitMin: 0.5,
  pitMax: 1.1,
  vMax: 0.2,
  aMax: 0.5,
  dropSpeed: 0.15,
  liftSpeed: 0.15,
  closeTime: 0.6,
  openTime: 0.4,
  gripStrength: 0.95,
  slipAngle: 0.08,
  slipGripPower: 3,
  slipRate: 3,
  damping: 0.8,
  g: 9.81,
};

export type CranePhase = "ready" | "drop" | "close" | "lift" | "carry" | "release";

export type CraneEvent =
  | { type: "grabbed"; id: number }
  | { type: "missed" }
  | { type: "dropped"; id: number; into: "pit" | "exit" } // 들고 가다 미끄러짐
  | { type: "delivered"; id: number }; // 출구로 나옴 = 뽑기 성공

export interface CraneInput {
  dir: -1 | 0 | 1; // 대기 중 좌우 버튼
  depth?: -1 | 0 | 1; // 대기 중 앞뒤 버튼 (-1 = 안쪽 ↑, +1 = 앞쪽 ↓, 없으면 0)
  drop: boolean; // 집기 버튼 (대기 중에만)
}

export interface CraneState {
  x: number; // 대차 x
  v: number; // 대차 속도
  a: number; // 대차 가속도 (흔들림을 일으킴)
  clawY: number; // 집게 끝 높이
  theta: number; // 줄의 흔들림 각도 (rad, 오른쪽 +)
  omega: number;
  z: number; // 대차 z
  vz: number;
  az: number;
  thetaZ: number; // 앞뒤 흔들림 각도 (rad, 앞쪽 +)
  omegaZ: number;
  phase: CranePhase;
  timer: number;
  held: PitItem | null;
  pit: PitItem[];
  carry: { fromX: number; fromZ: number; ux: number; uz: number; t: number; profile: Profile1D } | null; // 출구까지 직선
  rng: number;
  events: CraneEvent[]; // 이번 걸음에 일어난 일
}

const SUB = 1 / 240; // 내부 계산 간격 (흔들림 진자는 빠르게 진동해서 잘게)

export function createCrane(pit: PitItem[], seed: number, cfg: CraneConfig = DEFAULT_CRANE): CraneState {
  return {
    x: cfg.exitX,
    v: 0,
    a: 0,
    clawY: cfg.topY,
    theta: 0,
    omega: 0,
    z: cfg.exitZ,
    vz: 0,
    az: 0,
    thetaZ: 0,
    omegaZ: 0,
    phase: "ready",
    timer: 0,
    held: null,
    pit: pit.map((p) => ({ ...p })),
    carry: null,
    rng: seed >>> 0 || 1,
    events: [],
  };
}

/** 집게 바로 아래에 있는 인형 (집게 중심이 인형 반폭 원 안) */
function itemUnder(pit: PitItem[], x: number, z: number): PitItem | undefined {
  return pit.find((p) => Math.hypot(p.x - x, p.z - z) < p.w / 2);
}

/** 집기 성공 확률: 중심에서 (평면 거리로) 어긋날수록 (1 - (어긋남/반폭)²) 배로 줄어듦 */
export function gripChance(item: PitItem, x: number, z: number, cfg: CraneConfig = DEFAULT_CRANE): number {
  const r = Math.hypot(x - item.x, z - item.z) / (item.w / 2);
  return Math.max(0, 1 - r * r) * item.grip * cfg.gripStrength;
}

/** 인형(반지름 w/2 원)이 놓일 수 있는 중심 범위 */
export function pitBounds(w: number, cfg: CraneConfig = DEFAULT_CRANE) {
  const zr = Math.max(0, cfg.pitHalfDepth - w / 2);
  return { x0: cfg.pitMin + w / 2, x1: cfg.pitMax - w / 2, z0: -zr, z1: zr };
}

/** (x, z) 에 폭 w 인형을 놓으면 다른 인형과 겹치는지 */
export function overlaps(pit: PitItem[], x: number, z: number, w: number): boolean {
  return pit.some((p) => Math.hypot(p.x - x, p.z - z) < (p.w + w) / 2 - 1e-12);
}

const GRID = 0.005;

/** (x, z) 에서 가장 가까운 빈자리 (5mm 격자에서 찾음). 범위 안에 빈자리가 없으면 null */
export function nearestFree(pit: PitItem[], w: number, x: number, z: number, cfg: CraneConfig = DEFAULT_CRANE): { x: number; z: number } | null {
  const b = pitBounds(w, cfg);
  let best: { x: number; z: number } | null = null;
  let bestD = Infinity;
  const nx = Math.floor((b.x1 - b.x0) / GRID + 1e-9);
  const nz = Math.floor((b.z1 - b.z0) / GRID + 1e-9);
  for (let i = 0; i <= nx; i++) {
    const cx = b.x0 + i * GRID;
    for (let j = 0; j <= nz; j++) {
      const cz = b.z0 + j * GRID;
      const d = Math.hypot(cx - x, cz - z);
      if (d < bestD && !overlaps(pit, cx, cz, w)) [best, bestD] = [{ x: cx, z: cz }, d];
    }
  }
  return best;
}

/** 떨어진 인형을 더미에 놓기: 바닥 면 안으로, 다른 인형과 겹치면 가장 가까운 빈자리 (없으면 그 자리) */
export function placeItem(pit: PitItem[], item: PitItem, cfg: CraneConfig = DEFAULT_CRANE): PitItem[] {
  const b = pitBounds(item.w, cfg);
  let x = Math.min(b.x1, Math.max(b.x0, item.x));
  let z = Math.min(b.z1, Math.max(b.z0, item.z));
  if (overlaps(pit, x, z, item.w)) ({ x, z } = nearestFree(pit, item.w, x, z, cfg) ?? { x, z });
  return [...pit, { ...item, x, z }].sort((a, c) => a.x - c.x);
}

/** 내부 한 걸음 (h ≤ SUB) */
function substep(s: CraneState, h: number, input: CraneInput, cfg: CraneConfig, events: CraneEvent[]): CraneState {
  let { x, v, z, vz, clawY, phase, timer, held, pit, carry, rng } = s;
  let a = 0;
  let az = 0;
  const random = () => {
    const [u, next] = rand(rng);
    rng = next;
    return u;
  };

  switch (phase) {
    case "ready": {
      if (input.drop) {
        phase = "drop";
        v = 0; // 집기 버튼을 누르면 대차는 그 자리에 멈춤
        vz = 0;
        break;
      }
      // 두 축은 각자의 모터로 따로 움직임 (같은 최고 속도·가속도)
      const dv = Math.max(-cfg.aMax * h, Math.min(cfg.aMax * h, input.dir * cfg.vMax - v));
      a = dv / h;
      v += dv;
      x += v * h;
      if (x >= cfg.railMax) [x, v, a] = [cfg.railMax, 0, 0];
      if (x <= cfg.railMin) [x, v, a] = [cfg.railMin, 0, 0];
      const dvz = Math.max(-cfg.aMax * h, Math.min(cfg.aMax * h, (input.depth ?? 0) * cfg.vMax - vz));
      az = dvz / h;
      vz += dvz;
      z += vz * h;
      if (z >= cfg.railZMax) [z, vz, az] = [cfg.railZMax, 0, 0];
      if (z <= cfg.railZMin) [z, vz, az] = [cfg.railZMin, 0, 0];
      break;
    }
    case "drop": {
      const under = itemUnder(pit, x, z);
      const stopY = under ? under.h / 2 : 0; // 인형이면 집게 끝이 인형 중간 높이까지
      clawY -= cfg.dropSpeed * h;
      if (clawY <= stopY) [clawY, phase, timer] = [stopY, "close", 0];
      break;
    }
    case "close": {
      timer += h;
      if (timer < cfg.closeTime) break;
      const under = itemUnder(pit, x, z);
      const u = random();
      if (under && u < gripChance(under, x, z, cfg)) {
        held = under;
        pit = pit.filter((p) => p !== under);
        events.push({ type: "grabbed", id: under.id });
      } else {
        events.push({ type: "missed" });
      }
      [phase, timer] = ["lift", 0];
      break;
    }
    case "lift": {
      clawY += cfg.liftSpeed * h;
      if (clawY < cfg.topY) break;
      clawY = cfg.topY;
      const dx = cfg.exitX - x;
      const dz = cfg.exitZ - z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1e-12) {
        [phase, timer] = ["release", 0];
        if (held) events.push({ type: "delivered", id: held.id });
        held = null;
      } else {
        phase = "carry";
        carry = { fromX: x, fromZ: z, ux: dx / dist, uz: dz / dist, t: 0, profile: trapezoidProfile(dist, cfg.vMax, cfg.aMax) };
      }
      break;
    }
    case "carry": {
      const c = carry!;
      const t = Math.min(c.t + h, c.profile.duration);
      const smp = sampleProfile(c.profile, t);
      x = c.fromX + c.ux * smp.pos;
      z = c.fromZ + c.uz * smp.pos;
      [v, vz] = [c.ux * smp.vel, c.uz * smp.vel];
      [a, az] = [c.ux * smp.acc, c.uz * smp.acc];
      carry = { ...c, t };
      if (t >= c.profile.duration) {
        [x, v, a, carry, phase, timer] = [cfg.exitX, 0, 0, null, "release", 0];
        [z, vz, az] = [cfg.exitZ, 0, 0];
        if (held) events.push({ type: "delivered", id: held.id }); // 집게가 열리며 출구로
        held = null;
      }
      break;
    }
    case "release": {
      timer += h;
      if (timer >= cfg.openTime) [phase, timer] = ["ready", 0];
      break;
    }
  }

  // 흔들림: 대차 가속도가 매달린 집게를 반대로 밀어 진자 운동 (감쇠 포함), 좌우·앞뒤 따로
  const L = Math.max(0.05, cfg.railY - clawY);
  const swing = (th: number, om: number, acc: number) => {
    const al = -(cfg.g / L) * Math.sin(th) - (acc / L) * Math.cos(th) - cfg.damping * om;
    const o = om + al * h;
    return [th + o * h, o];
  };
  const [theta, omega] = swing(s.theta, s.omega, a);
  const [thetaZ, omegaZ] = swing(s.thetaZ, s.omegaZ, az);

  // 들고 있는 동안 크게 흔들리면 미끄러짐
  if (held && (phase === "lift" || phase === "carry")) {
    const over = Math.max(0, Math.hypot(theta, thetaZ) - cfg.slipAngle * held.grip ** cfg.slipGripPower);
    const u = random();
    if (u < 1 - Math.exp(-cfg.slipRate * over * h)) {
      const clawX = x + L * Math.sin(theta);
      const clawZ = z + L * Math.sin(thetaZ);
      if (Math.abs(clawX - cfg.exitX) < cfg.exitW / 2 && Math.abs(clawZ - cfg.exitZ) < cfg.exitW / 2) {
        events.push({ type: "dropped", id: held.id, into: "exit" }, { type: "delivered", id: held.id });
      } else {
        events.push({ type: "dropped", id: held.id, into: "pit" });
        pit = placeItem(pit, { ...held, x: clawX, z: clawZ }, cfg);
      }
      held = null;
    }
  }

  return { x, v, a, clawY, theta, omega, z, vz, az, thetaZ, omegaZ, phase, timer, held, pit, carry, rng, events: s.events };
}

/** dt 초 진행 (내부는 1/240초 이하로 나눠 계산). events 에는 이번 호출 동안 일어난 일만 */
export function stepCrane(state: CraneState, dt: number, input: CraneInput, cfg: CraneConfig = DEFAULT_CRANE): CraneState {
  const events: CraneEvent[] = [];
  const n = Math.max(1, Math.ceil(dt / SUB - 1e-9));
  let s = state;
  for (let i = 0; i < n; i++) {
    s = substep(s, dt / n, i === 0 ? input : { ...input, drop: false }, cfg, events);
  }
  return { ...s, events };
}
