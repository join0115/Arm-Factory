/**
 * 인형뽑기 경품: 직접 그린 단순 도형 캐릭터 3종 + 인형 더미 채우기 (순수 로직)
 */
import { rand } from "../factory/line";
import { type CraneConfig, DEFAULT_CRANE, type PitItem } from "./crane";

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

export const PIT_COUNT = 7; // 더미에 늘 있는 인형 수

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

/** 더미의 빈 구간들 [왼쪽, 오른쪽] */
function gaps(pit: PitItem[], cfg: CraneConfig): [number, number][] {
  const sorted = [...pit].sort((a, b) => a.x - b.x);
  const out: [number, number][] = [];
  let left = cfg.pitMin;
  for (const p of sorted) {
    out.push([left, p.x - p.w / 2]);
    left = p.x + p.w / 2;
  }
  out.push([left, cfg.pitMax]);
  return out;
}

/** 순서를 유지한 채 인형 사이 간격이 모두 같게 배치 */
function spreadEvenly(items: PitItem[], cfg: CraneConfig): PitItem[] {
  const total = items.reduce((sum, p) => sum + p.w, 0);
  const gap = (cfg.pitMax - cfg.pitMin - total) / (items.length + 1);
  let left = cfg.pitMin + gap;
  return items.map((p) => {
    const x = left + p.w / 2;
    left += p.w + gap;
    return { ...p, x };
  });
}

/**
 * 모자란 만큼 새 인형을 채움 (남은 인형은 그대로).
 * 아무 데나 놓으면 빈자리가 잘게 쪼개져 나중에 못 들어갈 수 있으므로,
 * 항상 **가장 넓은 빈 구간**에, 그 구간 가운데 근처(여유의 절반 안에서 무작위)에 놓는다.
 * 그래도 들어갈 틈이 없으면(빈틈이 잘게 쪼개짐) 끼워 넣고 전체를 고르게 다시 배치한다 —
 * 인형 7개 최대 폭 49cm < 더미 60cm 라 다시 배치하면 항상 들어감 (테스트: 시드 200개 × 20번).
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
  while (out.length < PIT_COUNT) {
    const g = generateDoll(r, id, 0, defectRate);
    r = g.rng;
    const all = gaps(out, cfg);
    const gi = all.reduce((best, cur, i) => (cur[1] - cur[0] > all[best][1] - all[best][0] ? i : best), 0);
    const [a, b] = all[gi];
    const slack = b - a - g.doll.w; // 인형이 들어가고 남는 폭
    const [u, next] = rand(r);
    r = next;
    if (slack >= 0) {
      const x = (a + b) / 2 + (u - 0.5) * slack * 0.5;
      out = [...out, { ...g.doll, x }].sort((p, q) => p.x - q.x);
    } else {
      // 빈틈은 합치면 충분한데 잘게 쪼개져 있음 → 가장 넓은 틈 자리에 끼워 넣고 전체를 고르게 다시 배치 (직원이 정리)
      const ordered = [...out.slice(0, gi), g.doll, ...out.slice(gi)];
      out = spreadEvenly(ordered, cfg);
    }
    id += 1;
  }
  return { pit: out, rng: r, nextId: id };
}
