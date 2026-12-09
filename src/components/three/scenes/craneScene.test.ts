import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CHUTE_TIME, type ArcadeState, createArcade, stepArcade } from "../../../lib/crane/arcade";
import { DEFAULT_CRANE as C } from "../../../lib/crane/crane";
import { ATTEMPTS } from "../../../lib/crane/game";
import { TRAY } from "../../../lib/crane/sorter";
import type { DollKind } from "../../../lib/crane/prizes";
import { aimInput, nearestItem } from "../../../lib/crane/testAim";
import { DEFAULT_ARM, forwardKinematics } from "../../../lib/robotics/kinematics";
import { build, labels, update } from "./craneScene";

const DT = 1 / 60;
const IDLE = { dir: 0 as const, drop: false };
const KINDS: DollKind[] = ["common", "uncommon", "rare"];
const world = (o: THREE.Object3D) => {
  o.updateWorldMatrix(true, false);
  return o.getWorldPosition(new THREE.Vector3());
};

// 정조준으로 한 판을 끝까지 돌리며 여러 순간을 모음 (미끄럼틀·정리 로봇이 든 순간 포함)
const states: ArcadeState[] = [];
{
  let a = createArcade(5);
  let frame = 0;
  const step = (input: Parameters<typeof stepArcade>[2]) => {
    a = stepArcade(a, DT, input);
    if (frame++ % 300 === 0 || (a.chute.length && states.filter((s) => s.chute.length).length < 8) || (a.sorter.held && states.filter((s) => s.sorter.held).length < 5)) states.push(a);
  };
  for (let n = 0; n < ATTEMPTS; n++) {
    const t = nearestItem(a.game.crane);
    for (let i = 0; i < 6000; i++) {
      const m = aimInput(a.game.crane, t);
      if (!m) break;
      step({ ...m, drop: false });
    }
    for (let i = 0; i < 120; i++) step(IDLE);
    step({ dir: 0, drop: true });
    for (let i = 0; i < 3600 && a.game.crane.phase !== "ready" && !a.game.over; i++) step(IDLE);
  }
  for (let i = 0; i < 60 * 30; i++) step(IDLE);
  states.push(a);
}

describe("인형뽑기 3D 장면 = 계산 상태", () => {
  it("여러 순간을 모음 (미끄럼틀 위·정리 로봇이 든 순간 포함)", () => {
    expect(states.length).toBeGreaterThan(10);
    expect(states.some((s) => s.chute.length)).toBe(true);
    expect(states.some((s) => s.sorter.held)).toBe(true);
  });

  it("대차 = 크레인 (x, z) (이 화면은 이동 없음)", () => {
    const p = build(new THREE.Scene());
    for (const s of states) {
      update(p, s);
      expect(world(p.cabinet.trolley).x).toBeCloseTo(s.game.crane.x, 9);
      expect(world(p.cabinet.trolley).z).toBeCloseTo(s.game.crane.z, 9);
    }
  });

  it("정리 로봇 팔 끝 = 순기구학(sorter.q)", () => {
    const p = build(new THREE.Scene());
    for (const s of states) {
      update(p, s);
      const tip = world(p.arm.grip);
      const fk = forwardKinematics(DEFAULT_ARM, s.sorter.q);
      expect(tip.x).toBeCloseTo(fk.x, 9);
      expect(tip.y).toBeCloseTo(fk.y, 9);
    }
  });

  it("미끄럼틀 인형은 t / CHUTE_TIME 따라 출구 → 받침대로 (2D 와 같은 길)", () => {
    const p = build(new THREE.Scene());
    const base = states.find((s) => s.chute.length)!;
    const c0 = base.chute[0];
    const at = (t: number) => {
      update(p, { ...base, chute: [{ ...c0, t }] });
      return world(p.dolls.get(c0.id)!);
    };
    const a = at(0), b = at(CHUTE_TIME / 2), c = at(CHUTE_TIME * 0.99);
    expect(p.dolls.get(c0.id)!.userData.place).toBe("chute");
    expect(a.x).toBeCloseTo(C.exitX, 9); // 출구에서 시작
    expect(a.x).toBeGreaterThan(b.x); // 받침대 쪽(왼쪽)으로
    expect(b.x).toBeGreaterThan(c.x);
    expect(c.x).toBeCloseTo(TRAY.x, 2); // 거의 받침대
    expect(c.y).toBeGreaterThan(TRAY.y); // 받침대 위에 얹힘
  });

  it("진열대 칸마다 보이는 인형 수 = min(6, 칸에 놓인 수)", () => {
    const p = build(new THREE.Scene());
    for (const s of states) {
      update(p, s);
      for (const k of KINDS) {
        const shown = [...p.dolls.values()].filter((d) => d.userData.place === `shelf:${k}`).length;
        expect(shown).toBe(Math.min(6, s.sorter.shelves[k].length));
      }
    }
    expect(KINDS.some((k) => states.at(-1)!.sorter.shelves[k].length > 0)).toBe(true);
  });

  it("정리 로봇이 든 인형은 그리퍼에 붙어 있음", () => {
    const p = build(new THREE.Scene());
    for (const s of states.filter((x) => x.sorter.held)) {
      update(p, s);
      const d = p.dolls.get(s.sorter.held!.id)!;
      expect(d.userData.place).toBe("arm");
      expect(world(d).distanceTo(world(p.arm.grip))).toBeLessThan(0.05);
    }
  });

  it("같은 상태로 여러 번 그려도 모형 수가 늘지 않고, 사라진 인형 모형은 정리됨", () => {
    const scene = new THREE.Scene();
    const p = build(scene);
    const count = () => {
      let n = 0;
      scene.traverse(() => n++);
      return n;
    };
    update(p, states[3]);
    const n1 = count();
    update(p, states[3]);
    expect(count()).toBe(n1);
    for (const s of states) update(p, s);
    const last = states.at(-1)!;
    const live = last.game.crane.pit.length + (last.game.crane.held ? 1 : 0) + last.chute.length + last.sorter.queue.length +
      (last.sorter.held ? 1 : 0) + KINDS.reduce((n, k) => n + Math.min(6, last.sorter.shelves[k].length), 0);
    expect(p.dolls.size).toBe(live);
  });

  it("표지판: 진열대 칸 이름과 개수, 받침대·정리 로봇", () => {
    const p = build(new THREE.Scene());
    const s = states.at(-1)!;
    update(p, s);
    const texts = labels(p, s).map((l) => l.text);
    for (const k of KINDS) expect(texts.some((t) => t.endsWith(` ${s.sorter.shelves[k].length}`))).toBe(true);
    expect(texts.some((t) => t.includes("받침대"))).toBe(true);
    expect(texts.some((t) => t.includes("정리 로봇"))).toBe(true);
  });
});
