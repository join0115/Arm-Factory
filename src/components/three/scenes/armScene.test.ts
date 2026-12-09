import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DEFAULT_ARM, type Joints, deg, forwardKinematics, maxReach } from "../../../lib/robotics/kinematics";
import { type ArmView, build, grabPoint, labels, update } from "./armScene";

const world = (o: THREE.Object3D) => {
  o.updateWorldMatrix(true, false);
  return o.getWorldPosition(new THREE.Vector3());
};
const POSES: Joints[] = [
  [deg(70), deg(-100), deg(-60)],
  [deg(30), deg(40), deg(-90)],
  [deg(120), deg(-30), deg(10)],
];
const view = (q: Joints, extra: Partial<ArmView> = {}): ArmView => ({
  q,
  gripper: "open",
  points: [],
  active: null,
  error: null,
  preview: [],
  trail: [],
  mode: "down",
  ...extra,
});

describe("로봇팔 3D 장면 = 계산 상태", () => {
  it("팔 끝 = 순기구학(q), 끌기 손잡이 = 팔 끝", () => {
    const p = build(new THREE.Scene());
    for (const q of POSES) {
      const v = view(q);
      update(p, v);
      const tip = world(p.arm.grip);
      const fk = forwardKinematics(DEFAULT_ARM, q);
      expect(tip.x).toBeCloseTo(fk.x, 9);
      expect(tip.y).toBeCloseTo(fk.y, 9);
      expect(tip.z).toBeCloseTo(0, 9);
      const g = grabPoint(p, v);
      expect(g[0]).toBeCloseTo(fk.x, 12);
      expect(g[1]).toBeCloseTo(fk.y, 12);
    }
  });

  it("티칭 포인트 표시 수·자리 = 포인트 수·위치, 늘었다 줄어도 맞음", () => {
    const p = build(new THREE.Scene());
    const pts = POSES.map((q) => forwardKinematics(DEFAULT_ARM, q));
    for (const n of [3, 1, 2, 0]) {
      update(p, view(POSES[0], { points: pts.slice(0, n) }));
      expect(p.markers.length).toBe(n);
      p.markers.forEach((m, i) => {
        expect(m.position.x).toBeCloseTo(pts[i].x, 12);
        expect(m.position.y).toBeCloseTo(pts[i].y, 12);
      });
    }
  });

  it("포인트 이름표 P1… (재생 중인 곳·막힌 곳 표시)", () => {
    const p = build(new THREE.Scene());
    const pts = POSES.map((q) => forwardKinematics(DEFAULT_ARM, q));
    const v = view(POSES[0], { points: pts, active: 1, error: 2 });
    update(p, v);
    const tags = labels(p, v).filter((l) => l.key.startsWith("pt"));
    expect(tags.map((t) => t.text)).toEqual(["P1", "▶ P2", "⛔ P3"]);
    expect(tags[2].tone).toBe("ng");
  });

  it("경로 미리보기 선 수 = 구간 수, 같은 목록이면 다시 만들지 않음", () => {
    const p = build(new THREE.Scene());
    const preview = [
      { toIndex: 0, motion: "PTP" as const, ok: true, points: [{ x: 0, y: 0.3 }, { x: 0.1, y: 0.3 }, { x: 0.2, y: 0.2 }] },
      { toIndex: 1, motion: "LIN" as const, ok: false, points: [{ x: 0.2, y: 0.2 }, { x: 0.3, y: 0.1 }] },
    ];
    update(p, view(POSES[0], { preview }));
    expect(p.paths.children.length).toBe(2);
    const first = p.paths.children[0];
    update(p, view(POSES[0], { preview }));
    expect(p.paths.children[0]).toBe(first);
    update(p, view(POSES[0], { preview: preview.slice(0, 1) }));
    expect(p.paths.children.length).toBe(1);
  });

  it("끝점 자취: 그리는 점 수 = 자취 점 수", () => {
    const p = build(new THREE.Scene());
    const trail = [{ x: 0, y: 0.3 }, { x: 0.05, y: 0.31 }, { x: 0.1, y: 0.3 }];
    update(p, view(POSES[0], { trail }));
    expect(p.trail.geometry.drawRange.count).toBe(3);
  });

  it("수직 잡기 범위는 수직 잡기 모드에서만, 최대 도달 표지판", () => {
    const p = build(new THREE.Scene());
    update(p, view(POSES[0], { mode: "down" }));
    expect(p.downZone.visible).toBe(true);
    update(p, view(POSES[0], { mode: "free" }));
    expect(p.downZone.visible).toBe(false);
    expect(labels(p, view(POSES[0])).some((l) => l.text.includes(`${Math.round(maxReach(DEFAULT_ARM) * 1000)}mm`))).toBe(true);
  });
});
