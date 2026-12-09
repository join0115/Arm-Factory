/**
 * 공용 3D 부품 (단순 도형, 시안 simulator-layout.html 의 모양·색).
 * 좌표: x 라인 방향, y 높이, z 앞뒤 (+z 화면 앞쪽). 2D (x, y) = 3D (x, y, 0).
 * 움직이는 부품은 set… 함수로 계산 상태를 그대로 옮긴다.
 */
import * as THREE from "three";
import type { CraneConfig, CraneState } from "../../lib/crane/crane";
import { type Defect, type DollKind, PRIZES } from "../../lib/crane/prizes";
import { DEFAULT_ARM, type Joints } from "../../lib/robotics/kinematics";

// ── 재질 (종류별 하나를 공유) ──
const std = (color: number, o: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1, ...o });

export const MAT = {
  alu: std(0xa9b1bb, { metalness: 0.5, roughness: 0.45 }),
  dark: std(0x2b3038),
  belt: std(0x24282e, { roughness: 0.9 }),
  roller: std(0x59616b),
  card: std(0xa77c4c, { roughness: 0.95 }),
  cardIn: std(0x6b4c2c),
  robot: std(0xf2c230, { roughness: 0.5 }),
  joint: std(0x30353d),
  reject: std(0x8f2f28),
  shelf: std(0x4a525c),
  metal: std(0xd6dbe1, { metalness: 0.4 }),
  cable: std(0xc9cfd6),
  eye: std(0x101215),
  lens: std(0x56b6ff, { emissive: 0x1a4f80 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x9cc4ff, transparent: true, opacity: 0.07, roughness: 0.1, depthWrite: false }),
};

export const DOLL_COLOR: Record<DollKind, number> = { common: 0x3b82f6, uncommon: 0xdb2777, rare: 0xd97706 };
const DOLL_MAT: Record<DollKind, THREE.MeshStandardMaterial> = {
  common: std(DOLL_COLOR.common, { roughness: 0.6 }),
  uncommon: std(DOLL_COLOR.uncommon, { roughness: 0.6 }),
  rare: std(DOLL_COLOR.rare, { roughness: 0.6 }),
};

/** 도형 하나를 만들어 붙임 (그림자 주고받기) */
export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D, name = "") {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  m.name = name;
  parent?.add(m);
  return m;
}

/** [x0,x1]×[y0,y1]×[z0,z1] 상자 */
export function block(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: THREE.Material, parent?: THREE.Object3D) {
  return mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, parent);
}

// ── 로봇팔 ──
export interface ArmModel {
  root: THREE.Group;
  /** 허리 회전 자리 (이번 범위에서는 항상 0°) */
  waist: THREE.Group;
  /** 관절 1·2·3 회전 묶음 (rotation.z = q[i]) */
  links: [THREE.Group, THREE.Group, THREE.Group];
  /** 팔 끝 (그리퍼 중심 = 순기구학 끝점) */
  grip: THREE.Group;
  fingers: [THREE.Mesh, THREE.Mesh];
}

export function makeArm(): ArmModel {
  const [L1, L2, L3] = DEFAULT_ARM.links;
  const root = new THREE.Group();
  root.position.set(DEFAULT_ARM.base.x, DEFAULT_ARM.base.y, 0);
  const waist = new THREE.Group();
  root.add(waist);
  mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.03, 32), MAT.dark, 0, 0.015, 0, waist);
  mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 32), MAT.robot, 0, 0.04, 0, waist);

  const link = (len: number, w: number, parent: THREE.Object3D, at: number) => {
    const g = new THREE.Group();
    g.position.x = at;
    parent.add(g);
    mesh(new THREE.BoxGeometry(len, w, w * 1.1), MAT.robot, len / 2, 0, 0, g);
    const j = mesh(new THREE.CylinderGeometry(w * 0.75, w * 0.75, w * 1.4, 24), MAT.joint, 0, 0, 0, g);
    j.rotation.x = Math.PI / 2;
    return g;
  };
  const j1 = link(L1, 0.034, waist, 0);
  const j2 = link(L2, 0.028, j1, L1);
  const j3 = link(L3, 0.02, j2, L2);
  const grip = new THREE.Group();
  grip.position.x = L3;
  j3.add(grip);
  // 손가락: 끝점을 사이에 두고 링크와 수직(로컬 y) 양쪽, 링크 방향(로컬 x)으로 뻗음
  const fingers = [-1, 1].map((s) => {
    const f = mesh(new THREE.BoxGeometry(0.05, 0.006, 0.016), MAT.joint, 0.005, s * 0.035, 0, grip);
    f.userData.side = s;
    return f;
  }) as [THREE.Mesh, THREE.Mesh];
  return { root, waist, links: [j1, j2, j3], grip, fingers };
}

/** 관절 각도·그리퍼를 모형에 그대로. heldWidth: 든 인형 폭(m) — 2D drawArm 과 같은 규칙 */
export function setArmPose(m: ArmModel, q: Joints, gripper: "open" | "closed", heldWidth: number | null) {
  m.waist.rotation.y = 0;
  for (let i = 0; i < 3; i++) m.links[i].rotation.z = q[i];
  const half = (heldWidth ?? 0.06) / 2;
  const spread = gripper === "open" ? half + 0.012 : half + 0.003;
  for (const f of m.fingers) f.position.y = (f.userData.side as number) * spread;
}

// ── 인형 ──
const STAR = (() => {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 0.45 : 1; // 반지름 1 기준, 크기는 scale 로
    if (i === 0) s.moveTo(r * Math.cos(a), r * Math.sin(a));
    else s.lineTo(r * Math.cos(a), r * Math.sin(a));
  }
  return s;
})();

/** 인형 하나 (중심이 원점). 눈은 앞(+z)에, 눈 빠짐 = 오른쪽 눈 없음, 찢김 = 오른쪽 위 물어뜯긴 자국 */
export function makeDoll(kind: DollKind, defect: Defect): THREE.Group {
  const g = new THREE.Group();
  const w = PRIZES[kind].w;
  const r = w / 2;
  let front: number;
  if (kind === "common") {
    mesh(new THREE.SphereGeometry(r, 24, 16), DOLL_MAT.common, 0, 0, 0, g, "body");
    front = r * 0.92;
  } else if (kind === "uncommon") {
    mesh(new THREE.BoxGeometry(w, w, w * 0.8), DOLL_MAT.uncommon, 0, 0, 0, g, "body");
    front = w * 0.4;
  } else {
    const depth = w * 0.4;
    const star = mesh(new THREE.ExtrudeGeometry(STAR, { depth: depth / r, bevelEnabled: false }), DOLL_MAT.rare, 0, 0, -depth / 2, g, "body");
    star.scale.setScalar(r);
    front = depth / 2;
  }
  const er = w * 0.06;
  for (const s of defect === "eye" ? [-1] : [-1, 1]) {
    mesh(new THREE.SphereGeometry(er, 8, 8), MAT.eye, s * w * 0.18, w * 0.05, front, g, "eye");
  }
  if (defect === "tear") mesh(new THREE.SphereGeometry(w * 0.16, 10, 8), MAT.eye, r * 0.62, r * 0.62, front * 0.6, g, "tear");
  return g;
}

// ── 상자(로트) · 진열대 · 불량함 ──
/** 위가 열린 상자. 바닥 아랫면이 y=0, 중심 x=z=0 */
export function makeOpenBin(w: number, h: number, d: number, tone: "shelf" | "reject" | "card"): THREE.Group {
  const g = new THREE.Group();
  const m = tone === "reject" ? MAT.reject : tone === "card" ? MAT.card : MAT.shelf;
  const t = 0.004;
  block(-w / 2, w / 2, 0, t, -d / 2, d / 2, tone === "card" ? MAT.cardIn : m, g);
  block(-w / 2, -w / 2 + t, 0, h, -d / 2, d / 2, m, g);
  block(w / 2 - t, w / 2, 0, h, -d / 2, d / 2, m, g);
  block(-w / 2, w / 2, 0, h, -d / 2, -d / 2 + t, m, g);
  block(-w / 2, w / 2, 0, tone === "card" ? h : h * 0.5, d / 2 - t, d / 2, m, g); // 진열대는 앞쪽이 낮아 안이 보임
  return g;
}

export const makeLotBox = (w = 0.1, h = 0.08, d = 0.09) => makeOpenBin(w, h, d, "card");

// ── 컨베이어 ──
export const BELT_TOP = 0.016;

export function makeConveyor(x0: number, x1: number): { root: THREE.Group; rollers: THREE.Mesh[] } {
  const root = new THREE.Group();
  block(x0, x1, 0, BELT_TOP, -0.07, 0.07, MAT.belt, root);
  for (const x of [x0 + 0.01, x1 - 0.01]) block(x - 0.008, x + 0.008, 0, BELT_TOP, -0.075, 0.075, MAT.alu, root);
  block(x0, x1, BELT_TOP, BELT_TOP + 0.006, -0.075, -0.07, MAT.alu, root);
  block(x0, x1, BELT_TOP, BELT_TOP + 0.006, 0.07, 0.075, MAT.alu, root);
  const rollers: THREE.Mesh[] = [];
  for (let x = x0 + 0.03; x < x1 - 0.01; x += 0.04) {
    const r = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 8), MAT.roller, x, BELT_TOP + 0.001, 0, root);
    r.rotation.x = Math.PI / 2;
    rollers.push(r);
  }
  return { root, rollers };
}

// ── 위를 보는 카메라 + 촬영 조명 ──
export function makeUpCamera(x: number, lensY: number): { root: THREE.Group; flash: THREE.PointLight } {
  const root = new THREE.Group();
  block(x - 0.015, x + 0.015, 0, lensY - 0.005, -0.015, 0.015, MAT.dark, root);
  mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.008, 20), MAT.lens, x, lensY - 0.001, 0, root);
  const flash = new THREE.PointLight(0x9fd0ff, 0, 0.6);
  flash.position.set(x, lensY + 0.06, 0);
  root.add(flash);
  return { root, flash };
}

// ── 신호등 타워 ──
export interface SignalTower {
  root: THREE.Group;
  /** 위에서부터 빨강 · 노랑 · 초록 */
  lamps: [THREE.Mesh, THREE.Mesh, THREE.Mesh];
}

export function makeSignalTower(): SignalTower {
  const root = new THREE.Group();
  mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.22, 8), MAT.alu, 0, 0.11, 0, root);
  const lamps = [0xef4444, 0xf2c230, 0x22c55e].map((c, i) =>
    mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.022, 16), std(c, { emissive: c, emissiveIntensity: 0.05 }), 0, 0.235 - i * 0.024, 0, root),
  ) as SignalTower["lamps"];
  return { root, lamps };
}

/** run = 초록, stop = 빨강, idle = 노랑 */
export function setSignal(t: SignalTower, s: "run" | "stop" | "idle") {
  const on = s === "stop" ? 0 : s === "idle" ? 1 : 2;
  t.lamps.forEach((l, i) => ((l.material as THREE.MeshStandardMaterial).emissiveIntensity = i === on ? 1.2 : 0.05));
}

// ── 좌표축 · 안전 구역 ──
export function makeAxes(len: number): THREE.Group {
  const g = new THREE.Group();
  const dirs: [THREE.Vector3, number][] = [
    [new THREE.Vector3(1, 0, 0), 0xef4444],
    [new THREE.Vector3(0, 1, 0), 0x22c55e],
    [new THREE.Vector3(0, 0, 1), 0x3b82f6],
  ];
  for (const [d, c] of dirs) g.add(new THREE.ArrowHelper(d, new THREE.Vector3(), len, c, len * 0.2, len * 0.12));
  return g;
}

/** 바닥의 노란 점선 사각형 (가운데가 원점) */
export function makeSafetyZone(w: number, d: number): THREE.LineSegments {
  const z = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, d)),
    new THREE.LineDashedMaterial({ color: 0xf2c230, dashSize: 0.03, gapSize: 0.02 }),
  );
  z.rotation.x = -Math.PI / 2;
  z.position.y = 0.002;
  z.computeLineDistances();
  return z;
}

// ── 인형뽑기 기계 ──
export const CABINET_3D = { left: 0.355, right: 1.12, top: 0.58, halfDepth: 0.17 };

export interface CabinetModel {
  root: THREE.Group;
  trolley: THREE.Mesh;
  cable: THREE.Mesh;
  /** 원점 = 집게 끝 */
  claw: THREE.Group;
  fingers: THREE.Mesh[];
}

/** offsetX: /crane 좌표를 옮겨 놓는 거리 (/line 은 CRANE_OFFSET) */
export function makeCabinet(cfg: CraneConfig, offsetX: number): CabinetModel {
  const root = new THREE.Group();
  const { left, right, top, halfDepth: Z } = CABINET_3D;
  const X0 = left + offsetX;
  const X1 = right + offsetX;
  const base = 0.05;
  block(X0, X1, 0, base, -Z, Z, MAT.dark, root);
  const glass = mesh(new THREE.BoxGeometry(X1 - X0, top - base, 2 * Z), MAT.glass, (X0 + X1) / 2, (top + base) / 2, 0, root);
  glass.castShadow = false;
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(X1 - X0, top - base, 2 * Z)), new THREE.LineBasicMaterial({ color: 0xb8c0c9 }));
  edges.position.set((X0 + X1) / 2, (top + base) / 2, 0);
  root.add(edges);
  block(cfg.railMin - 0.03 + offsetX, cfg.railMax + 0.03 + offsetX, cfg.railY + 0.012, cfg.railY + 0.024, -0.012, 0.012, MAT.alu, root); // 레일
  // 출구 칸막이
  const px = cfg.exitX + cfg.exitW / 2 + offsetX;
  block(px - 0.003, px + 0.003, base, base + 0.09, -Z, Z, MAT.alu, root);

  const trolley = mesh(new THREE.BoxGeometry(0.05, 0.025, 0.04), MAT.metal, 0, cfg.railY, 0, root);
  const cable = mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 1, 6), MAT.cable, 0, 0, 0, root);
  const claw = new THREE.Group();
  root.add(claw);
  mesh(new THREE.BoxGeometry(0.04, 0.014, 0.03), MAT.metal, 0, 0.045, 0, claw);
  const fingers = [-1, 1].map((s) => {
    const f = mesh(new THREE.BoxGeometry(0.005, 0.045, 0.02), MAT.metal, s * 0.03, 0.022, 0, claw);
    f.userData.side = s;
    return f;
  });
  return { root, trolley, cable, claw, fingers };
}

/** 크레인 상태 → 모형 (2D drawClaw 와 같은 식) */
export function setCrane(c: CabinetModel, s: CraneState, cfg: CraneConfig, offsetX: number) {
  const L = cfg.railY - s.clawY;
  const x = s.x + offsetX;
  const tipX = x + L * Math.sin(s.theta);
  const tipZ = s.z + L * Math.sin(s.thetaZ);
  const tipY = cfg.railY - L * Math.cos(s.theta) * Math.cos(s.thetaZ);
  c.trolley.position.set(x, cfg.railY, s.z);
  c.claw.position.set(tipX, tipY, tipZ);
  c.claw.rotation.set(-s.thetaZ, 0, s.theta);
  const topY = tipY + 0.045;
  const len = Math.max(0.001, Math.hypot(tipX - x, cfg.railY - topY, tipZ - s.z));
  c.cable.position.set((x + tipX) / 2, (cfg.railY + topY) / 2, (s.z + tipZ) / 2);
  c.cable.scale.y = len;
  c.cable.rotation.set(-s.thetaZ, 0, s.theta);
  const closing = s.phase === "close" ? s.timer / cfg.closeTime : 0;
  const closed = s.phase === "lift" || s.phase === "carry" ? 1 : closing;
  const spread = 0.045 * (1 - closed) + ((s.held?.w ?? 0.02) / 2 + 0.004) * closed;
  for (const f of c.fingers) f.position.x = (f.userData.side as number) * spread;
}
