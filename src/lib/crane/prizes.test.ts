import { describe, expect, it } from "vitest";
import { DEFAULT_CRANE as C } from "./crane";
import { type PitItem } from "./crane";
import { type Doll, type DollKind, PIT_COUNT, PRIZES, fillPit, generateDoll } from "./prizes";

/** 더미 바닥 면 안 (x·z 모두), 서로 겹치지 않음 (인형 = 반지름 w/2 원) */
// 일반 비교로 보고 틀린 곳만 문장으로 돌려줌 (expect 를 수십만 번 부르면 CI 5초 초과)
function pitProblem(pit: PitItem[]): string | null {
  for (const p of pit) {
    if (p.x - p.w / 2 < C.pitMin - 1e-9) return `인형 ${p.id} 왼쪽 밖 (x ${p.x})`;
    if (p.x + p.w / 2 > C.pitMax + 1e-9) return `인형 ${p.id} 오른쪽 밖 (x ${p.x})`;
    if (Math.abs(p.z) + p.w / 2 > C.pitHalfDepth + 1e-9) return `인형 ${p.id} 앞뒤 밖 (z ${p.z})`;
  }
  for (let i = 0; i < pit.length; i++)
    for (let j = i + 1; j < pit.length; j++)
      if (Math.hypot(pit[i].x - pit[j].x, pit[i].z - pit[j].z) < (pit[i].w + pit[j].w) / 2 - 1e-9) return `인형 ${pit[i].id}·${pit[j].id} 겹침`;
  return null;
}
function expectValidPit(pit: PitItem[]) {
  expect(pitProblem(pit)).toBeNull();
}

describe("인형 3종", () => {
  it("일반 1점 / 보통 3점 / 희귀 5점, 희귀할수록 작고 잘 안 잡힘", () => {
    const [c, u, r] = (["common", "uncommon", "rare"] as DollKind[]).map((k) => PRIZES[k]);
    expect([c.points, u.points, r.points]).toEqual([1, 3, 5]);
    expect(c.w).toBeGreaterThan(u.w);
    expect(u.w).toBeGreaterThan(r.w);
    expect(c.grip).toBeGreaterThan(u.grip);
    expect(u.grip).toBeGreaterThan(r.grip);
    for (const p of [c, u, r]) expect(p.name.length).toBeGreaterThan(0);
  });

  it("나오는 비율 약 60% / 30% / 10% (3000개)", () => {
    let rng = 5;
    const n: Record<DollKind, number> = { common: 0, uncommon: 0, rare: 0 };
    for (let i = 0; i < 3000; i++) {
      const g = generateDoll(rng, i, 0.7);
      rng = g.rng;
      n[g.doll.kind]++;
    }
    expect(n.common / 3000).toBeCloseTo(0.6, 1);
    expect(n.uncommon / 3000).toBeCloseTo(0.3, 1);
    expect(n.rare / 3000).toBeCloseTo(0.1, 1);
  });

  it("만든 인형은 그 종류의 크기·잡히기 쉬움을 가짐", () => {
    const g = generateDoll(9, 1, 0.7);
    const p = PRIZES[g.doll.kind];
    expect(g.doll).toMatchObject({ id: 1, w: p.w, h: p.h, grip: p.grip });
  });
});

describe("fillPit — 인형 더미 채우기", () => {
  it(`빈 더미 → ${PIT_COUNT}개, 바닥 면 안, 서로 겹치지 않음, id 모두 다름`, () => {
    const r = fillPit([], 3, 1);
    expect(r.pit).toHaveLength(PIT_COUNT);
    expectValidPit(r.pit);
    expect(new Set(r.pit.map((p) => p.id)).size).toBe(PIT_COUNT);
    expect(r.nextId).toBe(1 + PIT_COUNT);
  });

  it("인형들이 앞뒤로도 고르게 흩어져 있음 (시드 50개, 앞뒤로 3cm 넘게 나간 인형 40% 이상 — 고르게면 약 65%)", () => {
    let out = 0;
    let all = 0;
    for (let seed = 1; seed <= 50; seed++)
      for (const p of fillPit([], seed, 1).pit) {
        all++;
        if (Math.abs(p.z) > 0.03) out++;
      }
    expect(out / all).toBeGreaterThanOrEqual(0.4);
  });

  it("남은 인형은 없어지지 않고 순서도 그대로, 모자란 만큼만 채움", () => {
    const first = fillPit([], 3, 1);
    const kept = first.pit.slice(0, 5);
    const r = fillPit(kept, first.rng, first.nextId);
    expect(r.pit).toHaveLength(PIT_COUNT);
    const keptIds = kept.map((k) => k.id);
    expect(r.pit.map((p) => p.id).filter((id) => keptIds.includes(id))).toEqual(keptIds);
  });

  it("자리가 넉넉하면 남은 인형 위치는 그대로", () => {
    const kept = [0.55, 0.63, 0.71, 0.79, 0.87, 1.05].map((x, i) => ({ id: 101 + i, x, z: i % 2 ? 0.04 : -0.04, w: 0.07, h: 0.07, grip: 1 }));
    const r = fillPit(kept, 3, 1);
    for (const k of kept) expect(r.pit).toContainEqual(k);
  });

  it("같은 시드 → 같은 더미", () => {
    expect(fillPit([], 77, 1)).toEqual(fillPit([], 77, 1));
    expect(fillPit([], 77, 1).pit).not.toEqual(fillPit([], 78, 1).pit);
  });
});

describe("fillPit — 빈자리가 잘게 쪼개져도 항상 채워짐", () => {
  it("시드 200개 × 무작위로 1~3개 빼고 다시 채우기 20번 → 매번 정확히 개수만큼, 바닥 면 안, 겹치지 않음", () => {
    let firstBad: string | null = null;
    for (let seed = 1; seed <= 200 && !firstBad; seed++) {
      let r = fillPit([], seed, 1);
      let k = seed;
      for (let round = 0; round < 20 && !firstBad; round++) {
        k = (k * 1103515245 + 12345) >>> 0;
        const remove = 1 + (k % 3);
        const pit = r.pit.filter((_, i) => (i * 7 + k) % r.pit.length >= remove);
        r = fillPit(pit, r.rng, r.nextId);
        const bad = r.pit.length !== PIT_COUNT ? `${r.pit.length}개 (${PIT_COUNT}개여야 함)` : pitProblem(r.pit);
        if (bad) firstBad = `시드 ${seed} · ${round}번째: ${bad}`;
      }
    }
    expect(firstBad).toBeNull();
  });
});

describe("불량 인형 (통합 라인에서만)", () => {
  it("불량 비율 0(기본)이면 모두 none, 같은 시드의 더미는 불량 기능을 넣기 전과 똑같음", () => {
    const f = fillPit([], 42, 1);
    // 시드 42 기록. 처음 기록: 불량 기능을 넣기 전(1줄 더미).
    // 2026-12-09 다시 기록: 크레인 앞뒤(2차원 더미, 9개) 전환으로 배치 규칙이 바뀜 — 의도한 변경.
    // 불량 비율 0 이면 불량 난수를 쓰지 않는다는 성질은 아래 두 줄이 계속 확인
    expect({ pit: f.pit.map((d) => [d.id, (d as Doll).kind, +d.x.toFixed(6), +d.z.toFixed(6)]), rng: f.rng, nextId: f.nextId }).toEqual({
      pit: [
        [6, "common", 0.537037, -0.004967], [8, "common", 0.554843, -0.076263], [2, "uncommon", 0.6244, 0.004787],
        [4, "common", 0.66746, 0.06495], [5, "uncommon", 0.695781, -0.054494], [1, "uncommon", 0.772077, 0.063444],
        [9, "common", 0.851267, -0.04332], [3, "common", 0.866115, 0.062131], [7, "uncommon", 0.953116, 0.00546],
      ],
      rng: 2079754343,
      nextId: 10,
    });
    expect(fillPit([], 42, 1, C, 0)).toEqual(f);
    expect((f.pit as Doll[]).every((d) => d.defect === "none")).toBe(true);
  });

  it("불량 비율 0.2: 인형 5000개 중 불량 17~23%, 눈 빠짐·찢김이 각각 불량의 40~60%", () => {
    let rng = 7;
    const n = { none: 0, eye: 0, tear: 0 };
    for (let i = 0; i < 5000; i++) {
      const g = generateDoll(rng, i, 0, 0.2);
      rng = g.rng;
      n[g.doll.defect]++;
    }
    const bad = n.eye + n.tear;
    expect(bad / 5000).toBeGreaterThan(0.17);
    expect(bad / 5000).toBeLessThan(0.23);
    expect(n.eye / bad).toBeGreaterThan(0.4);
    expect(n.eye / bad).toBeLessThan(0.6);
  });

  it("불량이어도 종류 비율·크기·잡히는 정도는 정상과 같음", () => {
    let rng = 11;
    for (let i = 0; i < 300; i++) {
      const g = generateDoll(rng, i, 0, 0.5);
      rng = g.rng;
      const p = PRIZES[g.doll.kind];
      expect([g.doll.w, g.doll.h, g.doll.grip]).toEqual([p.w, p.h, p.grip]);
    }
  });
});
