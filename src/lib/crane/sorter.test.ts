import { describe, expect, it } from "vitest";
import { DEFAULT_ARM as ARM, PHI_DOWN, forwardKinematics, jointPositions, normalizeAngle, toDeg } from "../robotics/kinematics";
import { poseAt } from "../robotics/program";
import { type DollKind, PRIZES } from "./prizes";
import { type SortPhase, type SorterState, SHELF_X, TRAY, createSorter, enqueue, stepSorter } from "./sorter";

const DT = 1 / 60;
const KINDS: DollKind[] = ["common", "uncommon", "rare"];

function run(s: SorterState, seconds: number, watch?: (s: SorterState) => void) {
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    s = stepSorter(s, DT);
    watch?.(s);
  }
  return s;
}

const count = (s: SorterState) =>
  s.queue.length + (s.held ? 1 : 0) + KINDS.reduce((n, k) => n + s.shelves[k].length, 0);

describe("고정 위치와 경로 (3주차 공장 셀과 같은 방식)", () => {
  it("모든 고정 위치에서 그리퍼가 정확히 그 좌표, 수직 아래", () => {
    const s = createSorter();
    for (const [name, { target, q }] of Object.entries(s.poses)) {
      const p = forwardKinematics(ARM, q);
      expect(p.x, name).toBeCloseTo(target.x, 6);
      expect(p.y, name).toBeCloseTo(target.y, 6);
      expect(Math.abs(normalizeAngle(p.phi - PHI_DOWN)), name).toBeLessThan(1e-6);
    }
  });

  it("집는 높이 = 받침대 윗면 + 인형 높이 절반 (종류마다 다름), 진열대는 종류마다 다른 칸", () => {
    const s = createSorter();
    for (const k of KINDS) {
      expect(s.poses[`pick_${k}`].target).toEqual({ x: TRAY.x, y: TRAY.y + PRIZES[k].h / 2 });
      expect(s.poses[`shelf_${k}`].target.x).toBe(SHELF_X[k]);
    }
    expect(new Set(Object.values(SHELF_X)).size).toBe(3);
  });

  it("모든 경로 내내 팔꿈치 15cm 이상·손목 꺾임 150° 이하, 옮기는 중엔 그리퍼가 진열대 벽보다 높음", () => {
    const s = createSorter();
    for (const [name, prog] of Object.entries(s.motions)) {
      const T = prog.segments[0].duration;
      for (let i = 0; i <= 100; i++) {
        const q = poseAt(prog, { seg: 0, t: (T * i) / 100 }).q;
        expect(jointPositions(ARM, q)[1].y, `${name} 팔꿈치`).toBeGreaterThanOrEqual(0.15);
        expect(Math.abs(toDeg(normalizeAngle(q[2]))), `${name} 손목`).toBeLessThanOrEqual(150);
        if (name.startsWith("move") || name.startsWith("return")) expect(forwardKinematics(ARM, q).y, `${name}`).toBeGreaterThan(0.1);
      }
    }
  });
});

describe("정리 동작", () => {
  it("받침대가 비어 있으면 홈에서 대기, 그리퍼 열림", () => {
    const s = run(createSorter(), 5);
    expect(s.phase).toBe("wait");
    expect(s.q).toEqual(s.poses.home.q);
    expect(s.gripper).toBe("open");
  });

  it("인형 하나: 대기 → 접근 → 하강 → 집기 → 상승 → 이동 → 놓기 → 복귀 → 대기, 그 종류 진열대에", () => {
    const seen: SortPhase[] = ["wait"];
    const s = run(enqueue(createSorter(), { id: 7, kind: "rare" }), 30, (st) => {
      if (seen.at(-1) !== st.phase) seen.push(st.phase);
    });
    expect(seen).toEqual(["wait", "approach", "descend", "grip", "lift", "move", "release", "return", "wait"]);
    expect(s.shelves.rare.map((d) => d.id)).toEqual([7]);
    expect(s.queue).toEqual([]);
  });

  it("들고 있는 동안(상승·이동)만 그리퍼 닫힘", () => {
    run(enqueue(createSorter(), { id: 1, kind: "common" }), 30, (s) => {
      if (s.phase === "lift" || s.phase === "move") {
        expect(s.gripper).toBe("closed");
        expect(s.held).not.toBeNull();
      }
      if (s.phase === "approach" || s.phase === "return" || s.phase === "wait") {
        expect(s.gripper).toBe("open");
        expect(s.held).toBeNull();
      }
    });
  });

  it("여러 개가 쌓이면 온 순서대로, 각자 자기 종류 칸에 — 인형 수는 항상 보존", () => {
    let s = createSorter();
    const items = [
      { id: 1, kind: "common" as const },
      { id: 2, kind: "rare" as const },
      { id: 3, kind: "uncommon" as const },
      { id: 4, kind: "common" as const },
    ];
    for (const it of items) s = enqueue(s, it);
    const order: number[] = [];
    s = run(s, 60, (st) => {
      expect(count(st)).toBe(items.length);
      if (st.held && order.at(-1) !== st.held.id) order.push(st.held.id);
    });
    expect(order).toEqual([1, 2, 3, 4]);
    expect(s.shelves.common.map((d) => d.id)).toEqual([1, 4]);
    expect(s.shelves.uncommon.map((d) => d.id)).toEqual([3]);
    expect(s.shelves.rare.map((d) => d.id)).toEqual([2]);
  });

  it("사이클 타임 기록 (접근 시작 → 놓기 끝), 10개는 10 사이클 안에 모두 정리", () => {
    let s = createSorter();
    for (let i = 0; i < 10; i++) s = enqueue(s, { id: i + 1, kind: KINDS[i % 3] });
    s = run(s, 120);
    expect(s.cycleTimes).toHaveLength(10);
    const longest = Math.max(...s.cycleTimes);
    expect(longest).toBeGreaterThan(0);
    expect(KINDS.reduce((n, k) => n + s.shelves[k].length, 0)).toBe(10);
    expect(s.time).toBeGreaterThanOrEqual(s.cycleTimes.reduce((a, b) => a + b, 0) - 1e-6);
  });

  it("탭을 오래 비워 큰 시간 간격이 와도 단계를 건너뛰지 않고 모두 정리", () => {
    let s = createSorter();
    for (let i = 0; i < 3; i++) s = enqueue(s, { id: i + 1, kind: KINDS[i] });
    s = stepSorter(s, 60);
    expect(KINDS.reduce((n, k) => n + s.shelves[k].length, 0)).toBe(3);
    expect(s.cycleTimes).toHaveLength(3);
    expect(s.phase).toBe("wait");
  });

  it("원본 상태는 바뀌지 않음 (enqueue·stepSorter)", () => {
    const s0 = createSorter();
    const s1 = enqueue(s0, { id: 1, kind: "common" });
    expect(s0.queue).toEqual([]);
    stepSorter(s1, 5);
    expect(s1.queue).toHaveLength(1);
    expect(s1.phase).toBe("wait");
  });
});
