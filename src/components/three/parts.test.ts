import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DEFAULT_CRANE as C, createCrane } from "../../lib/crane/crane";
import { DEFAULT_ARM, type Joints, forwardKinematics } from "../../lib/robotics/kinematics";
import { makeArm, makeCabinet, makeDoll, makeSignalTower, setArmPose, setCrane, setSignal } from "./parts";

const world = (o: THREE.Object3D) => {
  o.updateWorldMatrix(true, false);
  return o.getWorldPosition(new THREE.Vector3());
};

describe("로봇팔 3D 모형 = 계산", () => {
  const poses: Joints[] = [
    [0.3, -0.8, -1.0],
    [1.2, 0.4, -2.0],
    [2.5, -1.5, 0.5],
  ];
  for (const q of poses) {
    it(`팔 끝 = 순기구학 (q = ${q.join(", ")})`, () => {
      const m = makeArm();
      setArmPose(m, q, "open", null);
      const p = world(m.grip);
      const fk = forwardKinematics(DEFAULT_ARM, q);
      expect(p.x).toBeCloseTo(fk.x, 9);
      expect(p.y).toBeCloseTo(fk.y, 9);
      expect(p.z).toBeCloseTo(0, 9);
    });
  }

  it("허리는 항상 0° (자리만)", () => {
    const m = makeArm();
    setArmPose(m, [1, 1, 1], "closed", 0.05);
    expect(m.waist.rotation.y).toBe(0);
  });

  it("그리퍼: 닫힘이 열림보다 손가락 사이가 좁음", () => {
    const gap = (g: "open" | "closed") => {
      const m = makeArm();
      setArmPose(m, [0.5, -0.5, -1.57], g, 0.06);
      return world(m.fingers[0]).distanceTo(world(m.fingers[1]));
    };
    expect(gap("closed")).toBeLessThan(gap("open"));
  });
});

describe("인형뽑기 3D 모형 = 계산", () => {
  it("대차 x = 계산 x + 옮긴 거리, 집게 끝 = 2D 그림과 같은 식", () => {
    const c = makeCabinet(C, 0.3);
    const s = { ...createCrane([], 1), x: 0.8, clawY: 0.3, theta: 0.1 };
    setCrane(c, s, C, 0.3);
    expect(world(c.trolley).x).toBeCloseTo(1.1, 9);
    const L = C.railY - s.clawY;
    const tip = world(c.claw);
    expect(tip.x).toBeCloseTo(0.8 + 0.3 + L * Math.sin(0.1), 9);
    expect(tip.y).toBeCloseTo(C.railY - L * Math.cos(0.1), 9);
  });
  it("대차·집게 z = 계산 z, 집게 끝 높이는 두 방향 흔들림을 모두 반영", () => {
    const c = makeCabinet(C, 0);
    const s = { ...createCrane([], 1), x: 0.8, z: -0.07, clawY: 0.3, theta: 0, thetaZ: 0.1 };
    setCrane(c, s, C, 0);
    const L = C.railY - s.clawY;
    expect(world(c.trolley).z).toBeCloseTo(-0.07, 9);
    const tip = world(c.claw);
    expect(tip.z).toBeCloseTo(-0.07 + L * Math.sin(0.1), 9);
    expect(tip.y).toBeCloseTo(C.railY - L * Math.cos(0.1), 9);
  });
});

describe("인형 · 신호등", () => {
  const eyes = (g: THREE.Object3D) => g.children.filter((o) => o.name === "eye").length;
  it("정상 인형은 눈 2개, 눈 빠짐은 1개", () => {
    for (const k of ["common", "uncommon", "rare"] as const) {
      expect(eyes(makeDoll(k, "none"))).toBe(2);
      expect(eyes(makeDoll(k, "eye"))).toBe(1);
    }
  });
  it("찢김 인형에는 물어뜯긴 자국이 있음", () => {
    expect(makeDoll("common", "tear").children.some((o) => o.name === "tear")).toBe(true);
    expect(makeDoll("common", "none").children.some((o) => o.name === "tear")).toBe(false);
  });
  it("신호등: 운전 = 초록만, 정지 = 빨강만 켜짐", () => {
    const t = makeSignalTower();
    const lit = () => t.lamps.map((l) => (l.material as THREE.MeshStandardMaterial).emissiveIntensity > 0.5);
    setSignal(t, "run");
    expect(lit()).toEqual([false, false, true]);
    setSignal(t, "stop");
    expect(lit()).toEqual([true, false, false]);
    setSignal(t, "idle");
    expect(lit()).toEqual([false, true, false]);
  });
});
