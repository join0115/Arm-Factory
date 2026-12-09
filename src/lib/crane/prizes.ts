/**
 * 인형뽑기 경품: 직접 그린 단순 도형 캐릭터 3종 + 인형 더미 채우기 (순수 로직)
 */
import { rand } from "../factory/line";
import { type CraneConfig, DEFAULT_CRANE, type PitItem, nearestFree, overlaps, pitBounds } from "./crane";

export type DollKind = "common" | "uncommon" | "rare";
/** 불량: 눈 하나 없음 / 테두리 오른쪽 위가 파임(실밥 터짐). 자세히 보면 보이는 크기 */
export type Defect = "none" | "eye" | "tear";

export interface Prize {
  kind: DollKind;
  name: string;
  rarity: string;
  shape: "circle" | "square" | "star";
  points: number;
  w: number; // m
  h: number;
  grip: number; // 잡히기 쉬움 (크레인 성공 확률·미끄러짐에 쓰임)
  chance: number; // 더미에 나오는 비율
}

export const PRIZES: Record<DollKind, Prize> = {
  common: { kind: "common", name: "동글이", rarity: "일반", shape: "circle", points: 1, w: 0.07, h: 0.07, grip: 1, chance: 0.6 },
  uncommon: { kind: "uncommon", name: "네모네", rarity: "보통", shape: "square", points: 3, w: 0.06, h: 0.06, grip: 0.75, chance: 0.3 },
  rare: { kind: "rare", name: "반짝별", rarity: "희귀", shape: "star", points: 5, w: 0.05, h: 0.05, grip: 0.5, chance: 0.1 },
};

export const PIT_COUNT = 9; // 더미에 늘 있는 인형 수 (5주차: 바닥 면 60 × 24cm 에 흩어 놓음)

export interface Doll extends PitItem {
  kind: DollKind;
  defect: Defect;
}

/**
 * 인형 하나 (종류는 나오는 비율대로).
 * defectRate > 0 일 때만 난수를 한 번 더 써서 불량을 정함 → 0(기본, /crane)이면 예전과 같은 난수 흐름
 */
export function generateDoll(rng: number, id: number, x: number, defectRate = 0): { doll: Doll; rng: number } {
  const [u, afterKind] = rand(rng);
  let next = afterKind;
  let defect: Defect = "none";
  if (defectRate > 0) {
    const [d, afterDefect] = rand(afterKind);
    next = afterDefect;
    if (d < defectRate) defect = d < defectRate / 2 ? "eye" : "tear";
  }
  const kind: DollKind = u < PRIZES.common.chance ? "common" : u < PRIZES.common.chance + PRIZES.uncommon.chance ? "uncommon" : "rare";
  const p = PRIZES[kind];
  return { doll: { id, kind, defect, x, z: 0, w: p.w, h: p.h, grip: p.grip }, rng: next };
}

const TRIES = 40; // 무작위 자리 후보 수

/** 고르게 다시 배치 (앞뒤 두 줄) — 빈자리가 정말 없을 때만 (직원이 정리) */
function arrange(items: PitItem[], cfg: CraneConfig): PitItem[] {
  const perRow = Math.ceil(items.length / 2);
  return items.map((p, i) => {
    const row = i < perRow ? 0 : 1;
    const k = row ? i - perRow : i;
    const n = row ? items.length - perRow : perRow;
    const x = cfg.pitMin + ((k + 0.5) * (cfg.pitMax - cfg.pitMin)) / n;
    return { ...p, x, z: (row ? 1 : -1) * cfg.pitHalfDepth * 0.4 };
  });
}

/**
 * 모자란 만큼 새 인형을 채움 (남은 인형은 그대로).
 * 바닥 면(x: pitMin~pitMax, z: ±pitHalfDepth)에서 무작위 자리 후보 TRIES 개 중 처음 빈자리에 놓고,
 * 모두 겹치면 마지막 후보에서 가장 가까운 빈자리, 그것도 없으면 전체를 고르게 다시 배치.
 * 인형 9개 최대 지름 7cm, 바닥 60 × 24cm → 실제로는 거의 항상 무작위 자리에 들어감 (테스트: 시드 200개 × 20번).
 */
export function fillPit(
  pit: PitItem[],
  rng: number,
  nextId: number,
  cfg: CraneConfig = DEFAULT_CRANE,
  defectRate = 0,
): { pit: PitItem[]; rng: number; nextId: number } {
  let out = [...pit];
  let r = rng >>> 0 || 1;
  let id = nextId;
  const next = () => {
    const [u, n] = rand(r);
    r = n;
    return u;
  };
  while (out.length < PIT_COUNT) {
    const g = generateDoll(r, id, 0, defectRate);
    r = g.rng;
    const b = pitBounds(g.doll.w, cfg);
    let spot: { x: number; z: number } | null = null;
    let last = { x: 0, z: 0 };
    for (let k = 0; k < TRIES && !spot; k++) {
      last = { x: b.x0 + next() * (b.x1 - b.x0), z: b.z0 + next() * (b.z1 - b.z0) };
      if (!overlaps(out, last.x, last.z, g.doll.w)) spot = last;
    }
    spot ??= nearestFree(out, g.doll.w, last.x, last.z, cfg);
    out = spot ? [...out, { ...g.doll, ...spot }] : arrange([...out, g.doll], cfg);
    out.sort((p, q) => p.x - q.x);
    id += 1;
  }
  return { pit: out, rng: r, nextId: id };
}
