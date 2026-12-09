import { describe, expect, it } from "vitest";
import { DEFAULT_CRANE as C } from "./crane";
import { type Doll, type DollKind, PIT_COUNT, PRIZES, fillPit, generateDoll } from "./prizes";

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
  it(`빈 더미 → ${PIT_COUNT}개, 더미 범위 안, 서로 겹치지 않음, id 모두 다름`, () => {
    const r = fillPit([], 3, 1);
    expect(r.pit).toHaveLength(PIT_COUNT);
    const xs = [...r.pit].sort((a, b) => a.x - b.x);
    for (const p of xs) {
      expect(p.x - p.w / 2).toBeGreaterThanOrEqual(C.pitMin - 1e-9);
      expect(p.x + p.w / 2).toBeLessThanOrEqual(C.pitMax + 1e-9);
    }
    for (let i = 1; i < xs.length; i++) expect(xs[i].x - xs[i - 1].x).toBeGreaterThanOrEqual((xs[i].w + xs[i - 1].w) / 2 - 1e-9);
    expect(new Set(r.pit.map((p) => p.id)).size).toBe(PIT_COUNT);
    expect(r.nextId).toBe(1 + PIT_COUNT);
  });

  it("남은 인형은 없어지지 않고 순서도 그대로, 모자란 만큼만 채움", () => {
    const first = fillPit([], 3, 1);
    const kept = first.pit.slice(0, 5);
    const r = fillPit(kept, first.rng, first.nextId);
    expect(r.pit).toHaveLength(PIT_COUNT);
    const keptIds = kept.map((k) => k.id);
    expect(r.pit.map((p) => p.id).filter((id) => keptIds.includes(id))).toEqual(keptIds);
  });

  it("한 개만 비었고 그 자리가 넉넉하면 남은 6개 위치는 그대로 (한 번 시도에 최대 1개가 빠짐)", () => {
    const kept = [0.55, 0.63, 0.71, 0.79, 0.87, 1.05].map((x, i) => ({ id: 101 + i, x, z: 0, w: 0.07, h: 0.07, grip: 1 }));
    const r = fillPit(kept, 3, 1);
    for (const k of kept) expect(r.pit).toContainEqual(k);
  });

  it("같은 시드 → 같은 더미", () => {
    expect(fillPit([], 77, 1)).toEqual(fillPit([], 77, 1));
    expect(fillPit([], 77, 1).pit).not.toEqual(fillPit([], 78, 1).pit);
  });
});

describe("fillPit — 빈자리가 잘게 쪼개져도 항상 채워짐", () => {
  it("시드 200개 × 무작위로 1~3개 빼고 다시 채우기 20번 → 매번 정확히 개수만큼, 겹치지 않음", () => {
    for (let seed = 1; seed <= 200; seed++) {
      let r = fillPit([], seed, 1);
      let k = seed;
      for (let round = 0; round < 20; round++) {
        k = (k * 1103515245 + 12345) >>> 0;
        const remove = 1 + (k % 3);
        const pit = r.pit.filter((_, i) => (i * 7 + k) % r.pit.length >= remove);
        r = fillPit(pit, r.rng, r.nextId);
        expect(r.pit).toHaveLength(PIT_COUNT);
        const xs = [...r.pit].sort((a, b) => a.x - b.x);
        for (let i = 1; i < xs.length; i++) expect(xs[i].x - xs[i - 1].x).toBeGreaterThanOrEqual((xs[i].w + xs[i - 1].w) / 2 - 1e-9);
      }
    }
  });
});

describe("불량 인형 (통합 라인에서만)", () => {
  it("불량 비율 0(기본)이면 모두 none, 같은 시드의 더미는 불량 기능을 넣기 전과 똑같음", () => {
    const f = fillPit([], 42, 1);
    // 불량 기능을 넣기 전 코드로 기록한 시드 42 결과
    expect({ pit: f.pit.map((d) => [d.id, (d as Doll).kind, +d.x.toFixed(6)]), rng: f.rng, nextId: f.nextId }).toEqual({
      pit: [
        [5, "uncommon", 0.547255], [3, "common", 0.630493], [7, "uncommon", 0.707818], [1, "uncommon", 0.786038],
        [4, "common", 0.885336], [2, "uncommon", 0.977026], [6, "common", 1.057902],
      ],
      rng: 4167084944,
      nextId: 8,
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
