import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { type FactoryState, createFactory, stepFactory } from "../../../lib/factory/factory";
import { DEFAULT_LINE as LINE } from "../../../lib/factory/line";
import { DEFAULT_ARM, forwardKinematics } from "../../../lib/robotics/kinematics";
import { build, labels, update } from "./factoryScene";

const DT = 1 / 60;
const ENV = { reducedMotion: false };
const world = (o: THREE.Object3D) => {
  o.updateWorldMatrix(true, false);
  return o.getWorldPosition(new THREE.Vector3());
};

// 공장을 3분 돌리며 여러 순간을 모음 (부품을 든 순간 포함)
const states: FactoryState[] = [];
{
  let s = createFactory(11);
  for (let i = 0; i < 60 * 180; i++) {
    s = stepFactory(s, DT);
    if (i % 300 === 0 || (s.cell.held && states.filter((x) => x.cell.held).length < 5)) states.push(s);
  }
  states.push(s);
}

describe("공장 3D 장면 = 계산 상태", () => {
  it("여러 순간을 모음 (부품을 든 순간, 정상·불량 상자에 담긴 순간 포함)", () => {
    expect(states.length).toBeGreaterThan(20);
    expect(states.some((s) => s.cell.held)).toBe(true);
    const last = states.at(-1)!;
    expect(last.bins.ok.length).toBeGreaterThan(10); // 10개 넘게 담겨도 최근 10개만 보이는지 확인용
    expect(last.bins.ng.length).toBeGreaterThan(0);
  });

  it("로봇 팔 끝 = 순기구학(cell.q)", () => {
    const p = build(new THREE.Scene());
    for (const s of states) {
      update(p, s, DT, ENV);
      const tip = world(p.arm.grip);
      const fk = forwardKinematics(DEFAULT_ARM, s.cell.q);
      expect(tip.x).toBeCloseTo(fk.x, 9);
      expect(tip.y).toBeCloseTo(fk.y, 9);
    }
  });

  it("벨트 위 부품 모형 x = 계산 부품 x, 벨트 윗면에 얹힘", () => {
    const p = build(new THREE.Scene());
    for (const s of states) {
      update(p, s, DT, ENV);
      const onBelt = [...p.parts.values()].filter((g) => g.userData.place === "belt");
      expect(onBelt.length).toBe(s.line.parts.length);
      for (const part of s.line.parts) {
        const g = p.parts.get(part.id)!;
        expect(g.position.x).toBeCloseTo(part.x, 12);
        expect(g.position.y).toBeCloseTo(LINE.beltY + LINE.partSize / 2, 12);
      }
    }
  });

  it("들고 있는 부품은 그리퍼 끝에", () => {
    const p = build(new THREE.Scene());
    for (const s of states.filter((x) => x.cell.held)) {
      update(p, s, DT, ENV);
      const g = p.parts.get(s.cell.held!.part.id)!;
      expect(g.userData.place).toBe("arm");
      expect(world(g).distanceTo(world(p.arm.grip))).toBeLessThan(1e-9);
    }
  });

  it("상자에 보이는 부품 = 최근 10개, 표지판 개수 = bins.ok / bins.ng 길이", () => {
    const p = build(new THREE.Scene());
    for (const s of states) {
      update(p, s, DT, ENV);
      for (const k of ["ok", "ng"] as const) {
        const shown = [...p.parts.entries()].filter(([, g]) => g.userData.place === `bin:${k}`).map(([id]) => id);
        expect(shown).toEqual(s.bins[k].slice(-10).map((b) => b.part.id)); // 최근 10개, 담긴 순서
      }
      const texts = labels(p, s).map((l) => l.text);
      expect(texts).toContain(`정상 ${s.bins.ok.length}`);
      expect(texts).toContain(`불량 ${s.bins.ng.length}`);
    }
  });

  it("같은 상태로 여러 번 그려도 모형 수가 늘지 않고, 사라진 부품 모형은 정리됨", () => {
    const scene = new THREE.Scene();
    const p = build(scene);
    const count = () => {
      let n = 0;
      scene.traverse(() => n++);
      return n;
    };
    update(p, states[5], DT, ENV);
    const n1 = count();
    update(p, states[5], DT, ENV);
    expect(count()).toBe(n1);
    for (const s of states) update(p, s, DT, ENV);
    const last = states.at(-1)!;
    expect(p.parts.size).toBe(last.line.parts.length + (last.cell.held ? 1 : 0) + Math.min(10, last.bins.ok.length) + Math.min(10, last.bins.ng.length));
  });

  it("센서: 맨 앞 부품이 센서에 멈춰 있을 때만 켜짐", () => {
    const p = build(new THREE.Scene());
    const on = states.find((s) => s.line.parts[0]?.x === LINE.sensorX)!;
    const off = states.find((s) => s.line.parts[0]?.x !== LINE.sensorX)!;
    update(p, on, DT, ENV);
    expect(p.sensorOn()).toBe(true);
    update(p, off, DT, ENV);
    expect(p.sensorOn()).toBe(false);
  });
});
