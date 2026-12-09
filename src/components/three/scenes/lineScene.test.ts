import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { forwardKinematics, DEFAULT_ARM } from "../../../lib/robotics/kinematics";
import { BINS } from "../../../lib/line/inspector";
import { CRANE_OFFSET } from "../../../lib/line/layout";
import { type PlantState } from "../../../lib/line/plant";
import { playAll } from "../../../lib/line/testPlayer";
import { build, labels, update } from "./lineScene";

const ENV = { reducedMotion: false };
const world = (o: THREE.Object3D) => {
  o.updateWorldMatrix(true, false);
  return o.getWorldPosition(new THREE.Vector3());
};

// 한 판을 끝까지 돌리며 여러 순간을 모아 둠 (검사 로봇이 인형을 든 순간 포함)
const states: PlantState[] = [];
let frame = 0;
playAll(7, (p) => {
  if (frame++ % 400 === 0 || (p.inspector.held && states.filter((s) => s.inspector.held).length < 5)) states.push(p);
});

describe("통합 라인 3D 장면 = 계산 상태", () => {
  it("여러 순간을 모음 (인형을 든 순간 포함)", () => {
    expect(states.length).toBeGreaterThan(10);
    expect(states.some((s) => s.inspector.held)).toBe(true);
  });

  it("검사 로봇 팔 끝 = 순기구학(inspector.q)", () => {
    const scene = new THREE.Scene();
    const p = build(scene);
    for (const s of states) {
      update(p, s, 1 / 60, ENV);
      const tip = world(p.arm.grip);
      const fk = forwardKinematics(DEFAULT_ARM, s.inspector.q);
      expect(tip.x).toBeCloseTo(fk.x, 9);
      expect(tip.y).toBeCloseTo(fk.y, 9);
    }
  });

  it("상자 모형 수·x = 계산 상자, 대차 = 크레인 (x + 이동, z)", () => {
    const p = build(new THREE.Scene());
    for (const s of states) {
      update(p, s, 1 / 60, ENV);
      expect([...p.boxes.keys()].sort()).toEqual(s.boxes.boxes.map((b) => b.lot).sort());
      for (const b of s.boxes.boxes) expect(p.boxes.get(b.lot)!.position.x).toBeCloseTo(b.x, 12);
      expect(world(p.cabinet.trolley).x).toBeCloseTo(s.game.crane.x + CRANE_OFFSET, 9);
      expect(world(p.cabinet.trolley).z).toBeCloseTo(s.game.crane.z, 9);
    }
  });

  it("칸마다 보이는 인형 수 = min(6, 칸에 놓인 수) (2D 와 같음)", () => {
    const p = build(new THREE.Scene());
    for (const s of states) {
      update(p, s, 1 / 60, ENV);
      for (const b of BINS) {
        const shown = [...p.dolls.values()].filter((d) => d.userData.place === `bin:${b}`).length;
        expect(shown).toBe(Math.min(6, s.inspector.bins[b].length));
      }
    }
  });

  it("검사 로봇이 든 인형은 그리퍼에 붙어 있음", () => {
    const p = build(new THREE.Scene());
    for (const s of states.filter((x) => x.inspector.held)) {
      update(p, s, 1 / 60, ENV);
      const d = p.dolls.get(s.inspector.held!.id)!;
      expect(d.userData.place).toBe("arm");
      expect(world(d).distanceTo(world(p.arm.grip))).toBeLessThan(0.05);
    }
  });

  it("같은 상태로 여러 번 그려도 모형 수가 늘지 않고, 사라진 인형 모형은 정리됨", () => {
    const scene = new THREE.Scene();
    const p = build(scene);
    update(p, states[3], 1 / 60, ENV);
    const count = () => {
      let n = 0;
      scene.traverse(() => n++);
      return n;
    };
    const n1 = count();
    update(p, states[3], 1 / 60, ENV);
    expect(count()).toBe(n1);
    for (const s of states) update(p, s, 1 / 60, ENV);
    const last = states.at(-1)!;
    const live = last.game.crane.pit.length + (last.game.crane.held ? 1 : 0) + last.boxes.boxes.reduce((n, b) => n + b.items.length, 0) +
      (last.inspector.held ? 1 : 0) + BINS.reduce((n, b) => n + Math.min(6, last.inspector.bins[b].length), 0);
    expect(p.dolls.size).toBe(live);
  });

  it("표지판: 상자마다 L-번호, OK·NG 칸 이름", () => {
    const p = build(new THREE.Scene());
    const s = states[5];
    update(p, s, 1 / 60, ENV);
    const texts = labels(p, s).map((l) => l.text);
    for (const b of s.boxes.boxes) expect(texts).toContain(`L-${b.lot}`);
    expect(texts.some((t) => t.startsWith("OK"))).toBe(true);
    expect(texts.some((t) => t.startsWith("NG"))).toBe(true);
  });
});
