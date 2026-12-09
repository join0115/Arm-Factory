import { describe, expect, it } from "vitest";
import {
  type CraneEvent,
  type CraneInput,
  type CraneState,
  type PitItem,
  DEFAULT_CRANE as C,
  createCrane,
  gripChance,
  placeItem,
  stepCrane,
} from "./crane";

const DT = 1 / 60;
const IDLE: CraneInput = { dir: 0, drop: false };

function item(id: number, x: number, over: Partial<PitItem> = {}): PitItem {
  return { id, x, z: 0, w: 0.06, h: 0.06, grip: 1, ...over };
}

/** seconds 동안 같은 입력으로 진행, 그동안 나온 이벤트 모음 */
function run(s: CraneState, seconds: number, input: CraneInput = IDLE, cfg = C) {
  const events: CraneEvent[] = [];
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    s = stepCrane(s, DT, input, cfg);
    events.push(...s.events);
  }
  return { s, events };
}

/** 목표 x 까지 수동으로 옮긴 뒤 멈출 때까지 기다림 (사람이 버튼을 떼는 것처럼) */
function moveTo(s: CraneState, x: number, cfg = C): CraneState {
  for (let i = 0; i < 6000 && Math.abs(s.x - x) > 0.002; i++) {
    const stopDist = (s.v * s.v) / (2 * cfg.aMax);
    const dir = s.x < x ? (x - s.x > stopDist ? 1 : 0) : s.x - x > stopDist ? -1 : 0;
    s = stepCrane(s, DT, { dir: dir as -1 | 0 | 1, drop: false }, cfg);
    if (dir === 0 && s.v === 0) break;
  }
  return run(s, 3, IDLE, cfg).s; // 흔들림 가라앉히기
}

/** 한 번 집기 시도 (drop → 끝나고 다시 대기까지) */
function attempt(s: CraneState, cfg = C) {
  s = stepCrane(s, DT, { dir: 0, drop: true }, cfg);
  const events: CraneEvent[] = [...s.events];
  for (let i = 0; i < 60 * 60 && s.phase !== "ready"; i++) {
    s = stepCrane(s, DT, IDLE, cfg);
    events.push(...s.events);
  }
  return { s, events };
}

describe("시작 상태", () => {
  it("출구 위, 집게는 맨 위에서 대기, 더미는 그대로", () => {
    const pit = [item(1, 0.7)];
    const s = createCrane(pit, 1);
    expect(s.phase).toBe("ready");
    expect(s.x).toBe(C.exitX);
    expect(s.clawY).toBe(C.topY);
    expect(s.pit).toEqual(pit);
    expect(s.held).toBeNull();
  });
});

describe("수동 이동 — 누르는 동안 가속, 떼면 감속", () => {
  it("오래 누르면 최고 속도까지만, 레일 끝을 넘지 않음", () => {
    let s = createCrane([], 1);
    let vMaxSeen = 0;
    for (let t = 0; t < 20; t += DT) {
      s = stepCrane(s, DT, { dir: 1, drop: false });
      vMaxSeen = Math.max(vMaxSeen, Math.abs(s.v));
      expect(s.x).toBeLessThanOrEqual(C.railMax + 1e-9);
    }
    expect(vMaxSeen).toBeCloseTo(C.vMax, 6);
    expect(s.x).toBe(C.railMax);
    expect(s.v).toBe(0);
    for (let t = 0; t < 20; t += DT) s = stepCrane(s, DT, { dir: -1, drop: false });
    expect(s.x).toBe(C.railMin);
  });

  it("떼면 정지 거리(v²/2a) 안에서 멈춤", () => {
    let s = run(createCrane([], 1), 2, { dir: 1, drop: false }).s;
    const x0 = s.x;
    const v0 = s.v;
    s = run(s, 3).s;
    expect(s.v).toBe(0);
    expect(s.x - x0).toBeLessThanOrEqual((v0 * v0) / (2 * C.aMax) + 1e-6);
  });

  it("움직이면 집게가 흔들리고, 멈추면 점점 잦아듦", () => {
    let s = run(createCrane([], 1), 1, { dir: 1, drop: false }).s;
    s = run(s, 0.6).s; // 감속 → 앞으로 쏠림
    const swing = (st: CraneState, sec: number) => {
      let m = 0;
      for (let t = 0; t < sec; t += DT) {
        st = stepCrane(st, DT, IDLE);
        m = Math.max(m, Math.abs(st.theta));
      }
      return { m, st };
    };
    const first = swing(s, 1);
    expect(first.m).toBeGreaterThan(0.01);
    const later = swing(run(first.st, 8).s, 1);
    expect(later.m).toBeLessThan(first.m * 0.2);
  });

  it("하강 중에는 방향키가 먹지 않음", () => {
    let s = moveTo(createCrane([], 1), 0.8);
    s = stepCrane(s, DT, { dir: 0, drop: true });
    const x = s.x;
    s = run(s, 0.5, { dir: 1, drop: false }).s;
    expect(s.phase).toBe("drop");
    expect(s.x).toBeCloseTo(x, 9);
  });
});

describe("하강 — 인형 위에서 멈춤", () => {
  it("인형 위면 집게 끝이 인형 중간 높이에서 멈추고, 빈 곳이면 바닥에서 멈춤", () => {
    const pit = [item(1, 0.7, { h: 0.08 })];
    let s = moveTo(createCrane(pit, 1), 0.7);
    s = stepCrane(s, DT, { dir: 0, drop: true });
    for (let i = 0; i < 600 && s.phase === "drop"; i++) s = stepCrane(s, DT, IDLE);
    expect(s.phase).toBe("close");
    expect(s.clawY).toBeCloseTo(0.04, 9);

    let e = moveTo(createCrane(pit, 1), 0.95);
    e = stepCrane(e, DT, { dir: 0, drop: true });
    for (let i = 0; i < 600 && e.phase === "drop"; i++) e = stepCrane(e, DT, IDLE);
    expect(e.clawY).toBe(0);
  });
});

describe("집기 성공 확률 — 중심에서 어긋날수록 낮아짐", () => {
  /** 같은 위치에서 시드만 바꿔 n번 시도한 성공률 (흔들림 미끄러짐은 끔) */
  function rate(offset: number, over: Partial<PitItem> = {}, n = 300) {
    const cfg = { ...C, slipRate: 0 };
    let ok = 0;
    const start = moveTo(createCrane([item(1, 0.7, over)], 1, cfg), 0.7 + offset, cfg);
    for (let seed = 1; seed <= n; seed++) {
      const r = attempt({ ...start, rng: seed * 7919 }, cfg);
      if (r.events.some((e) => e.type === "grabbed")) ok++;
    }
    return ok / n;
  }

  it("정중앙 ≥ 85%, 반폭의 80% 어긋나면 < 40%, 반폭 밖이면 0%", () => {
    const center = rate(0);
    const far = rate(0.03 * 0.8);
    expect(center).toBeGreaterThanOrEqual(0.85);
    expect(far).toBeLessThan(0.4);
    expect(rate(0.035)).toBe(0);
  });

  it("어긋날수록 단조 감소", () => {
    const rs = [0, 0.01, 0.02, 0.028].map((o) => rate(o));
    for (let i = 1; i < rs.length; i++) expect(rs[i]).toBeLessThanOrEqual(rs[i - 1]);
  });

  it("잡기 어려운 인형(grip 0.5)은 정중앙에서도 성공률이 절반 정도", () => {
    const r = rate(0, { grip: 0.5 });
    expect(r).toBeGreaterThan(0.35);
    expect(r).toBeLessThan(0.6);
  });
});

describe("한 번의 시도 전체", () => {
  it("성공: 잡기 → 올리기 → 출구로 자동 운반 → 놓기 → 출구로 배출, 다시 대기", () => {
    const cfg = { ...C, slipRate: 0, gripStrength: 1 };
    let s = moveTo(createCrane([item(1, 0.7), item(2, 0.9)], 3, cfg), 0.7, cfg);
    const r = attempt(s, cfg);
    s = r.s;
    expect(r.events.map((e) => e.type)).toEqual(["grabbed", "delivered"]);
    expect(r.events[1]).toMatchObject({ type: "delivered", id: 1 });
    expect(s.phase).toBe("ready");
    expect(s.x).toBe(C.exitX);
    expect(s.clawY).toBe(C.topY);
    expect(s.held).toBeNull();
    expect(s.pit.map((p) => p.id)).toEqual([2]);
  });

  it("운반 중 집게가 출구 쪽으로 움직이면 단계가 lift → carry → release 순서", () => {
    const cfg = { ...C, slipRate: 0, gripStrength: 1 };
    let s = moveTo(createCrane([item(1, 0.7)], 3, cfg), 0.7, cfg);
    s = stepCrane(s, DT, { dir: 0, drop: true }, cfg);
    const seen: string[] = [s.phase];
    for (let i = 0; i < 3600 && s.phase !== "ready"; i++) {
      s = stepCrane(s, DT, IDLE, cfg);
      if (seen.at(-1) !== s.phase) seen.push(s.phase);
    }
    expect(seen).toEqual(["drop", "close", "lift", "carry", "release", "ready"]);
  });

  it("실패: missed 이벤트, 그래도 출구로 돌아와 집게를 열고 대기 (실제 기계처럼)", () => {
    let s = moveTo(createCrane([item(1, 0.7)], 3), 0.95); // 빈 곳
    const r = attempt(s);
    s = r.s;
    expect(r.events.map((e) => e.type)).toEqual(["missed"]);
    expect(s.x).toBe(C.exitX);
    expect(s.pit).toHaveLength(1);
  });

  it("흔들려서 떨어진 인형은 더미로 돌아가거나(겹치지 않게) 운 좋으면 출구로 — 인형 수는 항상 보존", () => {
    const cfg = { ...C, slipRate: 200, slipAngle: 0, gripStrength: 1 }; // 조금만 흔들려도 떨어짐
    const pit = [item(1, 0.6), item(2, 0.7), item(3, 0.8), item(4, 0.9), item(5, 1.0)];
    let dropped = 0;
    for (let seed = 1; seed <= 20; seed++) {
      let s = moveTo(createCrane(pit, seed, cfg), 0.9, cfg);
      const r = attempt(s, cfg);
      s = r.s;
      const delivered = r.events.filter((e) => e.type === "delivered").length;
      dropped += r.events.filter((e) => e.type === "dropped").length;
      expect(s.pit.length + delivered).toBe(pit.length);
      for (let i = 0; i < s.pit.length; i++)
        for (let j = i + 1; j < s.pit.length; j++)
          expect(Math.hypot(s.pit[i].x - s.pit[j].x, s.pit[i].z - s.pit[j].z)).toBeGreaterThanOrEqual((s.pit[i].w + s.pit[j].w) / 2 - 1e-9);
    }
    expect(dropped).toBeGreaterThan(0);
  });

  it("같은 시드·같은 조작 → 같은 결과 (재현 가능)", () => {
    const pit = [item(1, 0.65), item(2, 0.8, { grip: 0.6 })];
    const a = attempt(moveTo(createCrane(pit, 42), 0.79));
    const b = attempt(moveTo(createCrane(pit, 42), 0.79));
    expect(a.events).toEqual(b.events);
    expect(a.s).toEqual(b.s);
  });

  it("탭을 오래 비워 큰 시간 간격이 와도 인형을 뚫고 내려가거나 레일을 넘지 않음", () => {
    let s = moveTo(createCrane([item(1, 0.7, { h: 0.08 })], 1), 0.7);
    s = stepCrane(s, DT, { dir: 0, drop: true });
    s = stepCrane(s, 30, IDLE);
    expect(s.clawY).toBeGreaterThanOrEqual(0);
    let m = createCrane([], 1);
    m = stepCrane(m, 30, { dir: 1, drop: false });
    expect(m.x).toBeLessThanOrEqual(C.railMax);
  });
});

describe("placeItem — 떨어진 인형을 더미에 놓기", () => {
  it("빈자리면 그 위치, 겹치면 가장 가까운 빈자리, 더미 범위 밖이면 안쪽으로", () => {
    const pit = [item(1, 0.7), item(2, 0.76)];
    const free = placeItem([], item(9, 0.8, { z: 0.05 })).find((p) => p.id === 9)!;
    expect([free.x, free.z]).toEqual([0.8, 0.05]);
    const placed = placeItem(pit, item(9, 0.72)).find((p) => p.id === 9)!;
    for (const p of pit) expect(Math.hypot(placed.x - p.x, placed.z - p.z)).toBeGreaterThanOrEqual(0.06 - 1e-9);
    expect(Math.hypot(placed.x - 0.72, placed.z)).toBeLessThan(0.07); // 가까운 자리 (멀리 보내지 않음)
    expect(placeItem([], item(9, 2)).find((p) => p.id === 9)!.x).toBeCloseTo(C.pitMax - 0.03, 9);
    expect(placeItem([], item(9, 0)).find((p) => p.id === 9)!.x).toBeCloseTo(C.pitMin + 0.03, 9);
    expect(placeItem([], item(9, 0.8, { z: 0.5 })).find((p) => p.id === 9)!.z).toBeCloseTo(C.pitHalfDepth - 0.03, 9);
  });

  it("더미가 빽빽해도 멈추지 않고 겹치지 않는 자리를 찾음", () => {
    let pit: PitItem[] = [];
    for (let i = 0; i < 14; i++) pit = placeItem(pit, item(i, 0.8, { z: 0 }));
    expect(pit).toHaveLength(14);
    for (let i = 0; i < pit.length; i++)
      for (let j = i + 1; j < pit.length; j++) expect(Math.hypot(pit[i].x - pit[j].x, pit[i].z - pit[j].z)).toBeGreaterThanOrEqual(0.06 - 1e-9);
  });

  it("원본 더미는 바꾸지 않음", () => {
    const pit = [item(1, 0.7)];
    const copy = JSON.parse(JSON.stringify(pit));
    placeItem(pit, item(9, 0.7));
    expect(pit).toEqual(copy);
  });
});

describe("미끄러짐 — 잘 안 잡히는(희귀) 인형만, 멀리서 잡을수록 위험 (원근님 결정)", () => {
  /** 잡은 것 중 운반하다 떨어뜨린 비율 */
  function slipRatio(x: number, grip: number, n = 300) {
    const cfg = { ...C, gripStrength: 1 };
    const start = moveTo(createCrane([item(1, x, { grip })], 1, cfg), x, cfg);
    let grabbed = 0;
    let dropped = 0;
    for (let seed = 1; seed <= n; seed++) {
      const r = attempt({ ...start, rng: seed * 7919 }, cfg);
      if (r.events.some((e) => e.type === "grabbed")) grabbed++;
      if (r.events.some((e) => e.type === "dropped")) dropped++;
    }
    return dropped / grabbed;
  }

  it("잘 잡히는 인형(grip 1)은 먼 곳에서 잡아도 3% 이하", () => {
    expect(slipRatio(1.0, 1)).toBeLessThanOrEqual(0.03);
  });

  it("희귀 인형(grip 0.5)은 먼 곳에서 잡으면 25% 이상 떨어짐, 출구 가까이에서 잡으면 그보다 덜", () => {
    const far = slipRatio(1.0, 0.5);
    const near = slipRatio(0.6, 0.5);
    expect(far).toBeGreaterThanOrEqual(0.25);
    expect(near).toBeLessThan(far);
  });
});

/** 목표 (x, z) 까지 두 축을 동시에 옮긴 뒤 흔들림 가라앉히기 */
function moveTo2(s: CraneState, x: number, z: number, cfg = C): CraneState {
  const axis = (pos: number, v: number, goal: number) => {
    const stop = (v * v) / (2 * cfg.aMax);
    return (goal - pos > Math.max(stop, 0.002) ? 1 : pos - goal > Math.max(stop, 0.002) ? -1 : 0) as -1 | 0 | 1;
  };
  for (let i = 0; i < 6000; i++) {
    const dir = axis(s.x, s.v, x);
    const depth = axis(s.z, s.vz, z);
    s = stepCrane(s, DT, { dir, depth, drop: false }, cfg);
    if (dir === 0 && depth === 0 && s.v === 0 && s.vz === 0) break;
  }
  return run(s, 3, IDLE, cfg).s;
}

describe("앞뒤 움직임 (2축 대차) — 5주차 3D", () => {
  it("시작은 출구 위 (z = exitZ), 흔들림 0", () => {
    const s = createCrane([], 1);
    expect([s.z, s.vz, s.thetaZ, s.omegaZ]).toEqual([C.exitZ, 0, 0, 0]);
  });

  it("↓(앞) 을 누르면 +z 로 가서 railZMax 에서 멈추고 속도 0, ↑(안쪽) 은 railZMin 까지", () => {
    let s = run(createCrane([], 1), 20, { dir: 0, depth: 1, drop: false }).s;
    expect(s.z).toBe(C.railZMax);
    expect(s.vz).toBe(0);
    expect(s.x).toBe(C.exitX);
    s = run(s, 20, { dir: 0, depth: -1, drop: false }).s;
    expect(s.z).toBe(C.railZMin);
  });

  it("대각선으로 모서리에 부딪혀도 두 축 모두 범위 안, 끝나면 두 축 모두 멈춤", () => {
    let s = createCrane([], 1);
    for (let t = 0; t < 20; t += DT) {
      s = stepCrane(s, DT, { dir: 1, depth: 1, drop: false });
      expect(s.x).toBeLessThanOrEqual(C.railMax + 1e-9);
      expect(s.z).toBeLessThanOrEqual(C.railZMax + 1e-9);
    }
    expect([s.x, s.z, s.v, s.vz]).toEqual([C.railMax, C.railZMax, 0, 0]);
  });

  it("앞뒤로만 움직이면 앞뒤 흔들림(thetaZ)만 생기고 좌우 흔들림(theta)은 0", () => {
    let s = run(createCrane([], 1), 0.6, { dir: 0, depth: 1, drop: false }).s;
    let m = 0;
    for (let t = 0; t < 1; t += DT) {
      s = stepCrane(s, DT, IDLE);
      m = Math.max(m, Math.abs(s.thetaZ));
      expect(s.theta).toBe(0);
    }
    expect(m).toBeGreaterThan(0.01);
  });

  it("잡기 확률은 평면 거리: 바로 위 = grip × 세기, (w/4, w/4) 어긋나면 그 절반", () => {
    const it0 = item(1, 0.7, { z: 0.05 });
    expect(gripChance(it0, 0.7, 0.05)).toBeCloseTo(C.gripStrength, 12);
    expect(gripChance(it0, 0.7 + 0.015, 0.05 + 0.015)).toBeCloseTo(C.gripStrength * 0.5, 12);
    expect(gripChance(it0, 0.7, 0.05 + 0.031)).toBe(0);
  });

  it("앞뒤가 인형 반폭 밖으로 어긋나면 인형을 지나쳐 바닥까지 내려감", () => {
    let s = moveTo2(createCrane([item(1, 0.7, { h: 0.08 })], 1), 0.7, 0.05);
    s = stepCrane(s, DT, { dir: 0, drop: true });
    for (let i = 0; i < 600 && s.phase === "drop"; i++) s = stepCrane(s, DT, IDLE);
    expect(s.clawY).toBe(0);
  });

  it("앞뒤로 옮겨 정확히 위에서 집으면 잡힘 (z 가 다른 인형)", () => {
    const cfg = { ...C, slipRate: 0, gripStrength: 1 };
    const s = moveTo2(createCrane([item(1, 0.8, { z: -0.08 })], 1, cfg), 0.8, -0.08, cfg);
    expect(attempt(s, cfg).events.map((e) => e.type)).toEqual(["grabbed", "delivered"]);
  });

  it("운반은 출구 (exitX, exitZ) 까지 직선 — 두 축이 같은 비율로 줄고 동시에 도착", () => {
    const cfg = { ...C, slipRate: 0, gripStrength: 1 };
    let s = moveTo2(createCrane([item(1, 1.0, { z: 0.1 })], 1, cfg), 1.0, 0.1, cfg);
    const x0 = s.x;
    const z0 = s.z;
    s = stepCrane(s, DT, { dir: 0, drop: true }, cfg);
    let carried = 0;
    for (let i = 0; i < 3600 && s.phase !== "ready"; i++) {
      s = stepCrane(s, DT, IDLE, cfg);
      if (s.phase === "carry") {
        carried++;
        expect((C.exitX - s.x) / (C.exitX - x0)).toBeCloseTo((C.exitZ - s.z) / (C.exitZ - z0), 9);
      }
    }
    expect(carried).toBeGreaterThan(10);
    expect([s.x, s.z]).toEqual([C.exitX, C.exitZ]);
  });

  it("미끄러짐은 두 방향 흔들림을 합친 크기로 — 앞뒤로만 흔들려도 떨어질 수 있음", () => {
    const cfg = { ...C, gripStrength: 1, slipRate: 50 };
    const start = moveTo2(createCrane([item(1, C.exitX, { z: 0.11, grip: 0.5 })], 1, cfg), C.exitX, 0.11, cfg);
    let dropped = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = attempt({ ...start, rng: seed * 7919 }, cfg);
      if (r.events.some((e) => e.type === "dropped")) dropped++;
    }
    expect(dropped).toBeGreaterThan(0);
  });

  it("같은 시드·같은 2축 조작 → 같은 결과", () => {
    const pit = [item(1, 0.65, { z: 0.06 }), item(2, 0.8, { z: -0.05, grip: 0.6 })];
    const a = attempt(moveTo2(createCrane(pit, 42), 0.79, -0.04));
    const b = attempt(moveTo2(createCrane(pit, 42), 0.79, -0.04));
    expect(a.events).toEqual(b.events);
    expect(a.s).toEqual(b.s);
  });
});
