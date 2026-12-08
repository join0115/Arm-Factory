/**
 * 공장 라인: 부품 생성 + 컨베이어 (화면과 무관한 순수 로직)
 *
 * 좌표: 로봇팔과 같은 월드 좌표(m). 부품은 오른쪽(spawnX)에서 들어와 왼쪽으로 이동하고,
 * 맨 앞 부품이 센서(sensorX)에 닿으면 벨트 전체가 멈춘다 → 로봇팔이 집어 가면 다시 움직인다.
 * 벨트는 한 덩어리라 위의 부품이 모두 같이 움직이므로 부품끼리 겹치지 않는다.
 * 난수는 상태에 담긴 시드로만 만든다 → 같은 시드면 항상 같은 결과 (재현·테스트 가능).
 */

export type Defect = "none" | "chipped" | "color";

export interface Part {
  id: number;
  x: number; // 부품 중심의 x (m)
  defect: Defect; // 정답 (비전 검사가 얼마나 맞혔는지 재는 데 씀 — 판정에 쓰면 안 됨)
  hue: number; // 색상 (도)
  chip: { corner: 0 | 1 | 2 | 3; size: number } | null; // 깨진 모서리 (size: 한 변 대비 잘린 길이)
}

export interface LineConfig {
  speed: number; // 벨트 속도 (m/s)
  spawnX: number; // 투입 위치
  sensorX: number; // 광센서 위치 (여기서 멈춤 = 로봇팔이 집는 곳)
  cameraX: number; // 가상 카메라 위치
  beltY: number; // 벨트 윗면 높이
  partSize: number; // 부품 한 변 (m)
  gap: number; // 투입할 때 앞 부품과의 최소 간격 (m)
  spawnInterval: number; // 투입 주기 (s)
  defectRate: number;
  hue: number; // 정상 부품의 기준 색상 (도)
}

export const DEFAULT_LINE: LineConfig = {
  speed: 0.08,
  spawnX: 0.72,
  sensorX: 0.38,
  cameraX: 0.55,
  beltY: 0.04,
  partSize: 0.04,
  gap: 0.1,
  spawnInterval: 2.5,
  defectRate: 0.2,
  hue: 212,
};

export interface LineState {
  parts: Part[]; // x 가 작은(센서에 가까운) 순서
  nextId: number;
  rng: number; // 난수 상태
  spawnTimer: number;
  moving: boolean; // 벨트가 움직이는 중인지
}

// ── 난수 (mulberry32: 작고 빠른 시드 난수) ─────────────

export function rand(state: number): [number, number] {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}

/** 부품 하나 만들기 — 불량률만큼 깨짐/색 불량을 반반 */
export function generatePart(rng: number, id: number, cfg: LineConfig): { part: Part; rng: number } {
  let r = rng;
  const next = () => {
    const [v, s] = rand(r);
    r = s;
    return v;
  };
  const u = next();
  const defect: Defect = u >= cfg.defectRate ? "none" : u < cfg.defectRate / 2 ? "chipped" : "color";
  let hue = cfg.hue + (next() * 2 - 1) * 6; // 정상도 조금씩은 다름
  let chip: Part["chip"] = null;
  if (defect === "color") {
    const sign = next() < 0.5 ? -1 : 1;
    hue = cfg.hue + sign * (35 + next() * 35);
  } else if (defect === "chipped") {
    chip = { corner: Math.floor(next() * 4) as 0 | 1 | 2 | 3, size: 0.4 + next() * 0.2 };
  }
  return { part: { id, x: cfg.spawnX, defect, hue, chip }, rng: r };
}

export function createLine(seed: number, cfg: LineConfig = DEFAULT_LINE): LineState {
  return { parts: [], nextId: 1, rng: seed >>> 0 || 1, spawnTimer: cfg.spawnInterval, moving: true };
}

/** dt 초 진행: 벨트 이동(센서에서 정확히 멈춤) → 자리가 있으면 새 부품 투입 */
export function stepLine(state: LineState, dt: number, cfg: LineConfig = DEFAULT_LINE): LineState {
  let parts = state.parts;
  if (parts.length > 0) {
    const room = parts[0].x - cfg.sensorX; // 맨 앞 부품이 센서까지 남은 거리
    const dx = Math.min(cfg.speed * dt, room);
    if (dx > 0) parts = parts.map((p, i) => ({ ...p, x: i === 0 && dx === room ? cfg.sensorX : p.x - dx }));
  }

  let { nextId, rng } = state;
  let spawnTimer = state.spawnTimer + dt;
  const last = parts.at(-1);
  if (spawnTimer >= cfg.spawnInterval && (!last || last.x <= cfg.spawnX - cfg.gap)) {
    const g = generatePart(rng, nextId, cfg);
    parts = [...parts, g.part];
    rng = g.rng;
    nextId += 1;
    spawnTimer = 0;
  }

  const moving = parts.length === 0 || parts[0].x > cfg.sensorX;
  return { parts, nextId, rng, spawnTimer, moving };
}

/** 센서 위에 멈춰 있는 부품 (없으면 null) */
export function partAtSensor(state: LineState, cfg: LineConfig = DEFAULT_LINE): Part | null {
  const p = state.parts[0];
  return p && p.x === cfg.sensorX ? p : null;
}

/** 로봇팔이 센서 위 부품을 집어 감 */
export function pickAtSensor(state: LineState, cfg: LineConfig = DEFAULT_LINE): { state: LineState; part: Part | null } {
  const part = partAtSensor(state, cfg);
  if (!part) return { state, part: null };
  return { state: { ...state, parts: state.parts.slice(1) }, part };
}
