/**
 * 통합 라인(/line) 3D 장면: 시안 배치 그대로, 계산 상태(PlantState)를 매 프레임 옮겨 놓기만 함.
 * 인형 모형은 id 로 관리 — 같은 인형이 더미 → 집게 → 상자 → 검사 로봇 → 칸으로 옮겨 다님.
 */
import * as THREE from "three";
import { DEFAULT_CRANE as C } from "../../../lib/crane/crane";
import { type Defect, type DollKind, PRIZES } from "../../../lib/crane/prizes";
import { BINS } from "../../../lib/line/inspector";
import { BIN_X, CAMERA, CRANE_OFFSET, FILL_X, UNLOAD } from "../../../lib/line/layout";
import type { PlantState } from "../../../lib/line/plant";
import { DEFAULT_ARM, forwardKinematics } from "../../../lib/robotics/kinematics";
import type { Label, SceneEnv } from "../Scene3D";
import {
  type ArmModel,
  BELT_TOP,
  type CabinetModel,
  type SignalTower,
  makeArm,
  makeAxes,
  makeCabinet,
  makeConveyor,
  makeDoll,
  makeLotBox,
  makeOpenBin,
  makeSafetyZone,
  makeSignalTower,
  makeUpCamera,
  setArmPose,
  setCrane,
  setSignal,
} from "../parts";

const BIN = { w: 0.1, h: 0.08, d: 0.1 };
const BIN_SHOWN = 6; // 칸마다 보여 주는 인형 수 (2D 와 같음)
const BOX_ITEM_OFFSET = [0, -0.028, 0.028];
const AXES_AT: [number, number, number] = [-0.62, 0.002, 0.3];
const AXIS_LEN = 0.14;
const SIGNAL_AT: [number, number] = [0.2, -0.2];

export interface LineParts {
  scene: THREE.Scene;
  arm: ArmModel;
  cabinet: CabinetModel;
  rollers: THREE.Mesh[];
  flash: THREE.PointLight;
  signal: SignalTower;
  boxes: Map<number, THREE.Group>; // 로트 번호 → 상자
  dolls: Map<number, THREE.Group>; // 인형 id → 모형 (userData.place: 어디에 있는지)
}

export function build(scene: THREE.Scene): LineParts {
  const zone = makeSafetyZone(0.78, 0.44);
  zone.position.x = -0.19;
  scene.add(zone);
  const axes = makeAxes(AXIS_LEN);
  axes.position.set(...AXES_AT);
  scene.add(axes);

  for (const b of BINS) {
    const g = makeOpenBin(BIN.w, BIN.h, BIN.d, b === "reject" ? "reject" : "shelf");
    g.position.x = BIN_X[b];
    scene.add(g);
  }
  const cam = makeUpCamera(CAMERA.x, CAMERA.y);
  scene.add(cam.root);
  const conveyor = makeConveyor(UNLOAD.x - 0.07, FILL_X + 0.07);
  scene.add(conveyor.root);
  const signal = makeSignalTower();
  signal.root.position.set(SIGNAL_AT[0], 0, SIGNAL_AT[1]);
  scene.add(signal.root);
  const cabinet = makeCabinet(C, CRANE_OFFSET);
  scene.add(cabinet.root);
  const arm = makeArm();
  scene.add(arm.root);

  return { scene, arm, cabinet, rollers: conveyor.rollers, flash: cam.flash, signal, boxes: new Map(), dolls: new Map() };
}

interface Placement {
  id: number;
  kind: DollKind;
  defect: Defect;
  at: [number, number, number];
  scale: number;
  place: string;
}

/** 지금 상태에서 보여야 할 인형들과 위치 (2D 그림과 같은 자리) */
function placements(s: PlantState): Placement[] {
  const out: Placement[] = [];
  const { game, boxes, inspector } = s;
  const crane = game.crane;
  for (const it of crane.pit) {
    out.push({ id: it.id, kind: game.kinds[it.id], defect: game.defects[it.id], at: [it.x + CRANE_OFFSET, it.h / 2, it.z], scale: 1, place: "pit" });
  }
  if (crane.held) {
    const L = C.railY - crane.clawY;
    const at: [number, number, number] = [
      crane.x + CRANE_OFFSET + L * Math.sin(crane.theta),
      C.railY - L * Math.cos(crane.theta) * Math.cos(crane.thetaZ),
      crane.z + L * Math.sin(crane.thetaZ),
    ];
    out.push({ id: crane.held.id, kind: game.kinds[crane.held.id], defect: game.defects[crane.held.id], at, scale: 1, place: "claw" });
  }
  for (const box of boxes.boxes) {
    box.items.forEach((d, i) => {
      out.push({ id: d.id, kind: d.kind, defect: d.defect, at: [box.x + BOX_ITEM_OFFSET[i], UNLOAD.y + PRIZES[d.kind].h / 2, 0], scale: 1, place: `box:${box.lot}` });
    });
  }
  if (inspector.held) {
    const h = inspector.held;
    const fk = forwardKinematics(DEFAULT_ARM, inspector.q);
    out.push({ id: h.id, kind: h.kind, defect: h.defect, at: [fk.x, fk.y, 0], scale: 1, place: "arm" });
  }
  for (const b of BINS) {
    inspector.bins[b].slice(-BIN_SHOWN).forEach((d, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      out.push({ id: d.id, kind: d.kind, defect: d.defect, at: [BIN_X[b] - 0.03 + col * 0.03, 0.017 + row * 0.03, 0], scale: 0.026 / PRIZES[d.kind].w, place: `bin:${b}` });
    });
  }
  return out;
}

/** 인형 모형 정리: 도형만 (재질은 부품끼리 공유) */
function removeDoll(g: THREE.Group) {
  g.removeFromParent();
  g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
}

export function update(p: LineParts, s: PlantState, dt: number, env: SceneEnv): void {
  const { inspector, game } = s;
  setArmPose(p.arm, inspector.q, inspector.gripper, inspector.held ? PRIZES[inspector.held.kind].w : null);
  setCrane(p.cabinet, game.crane, C, CRANE_OFFSET);
  setSignal(p.signal, s.finished ? "idle" : "run");
  p.flash.intensity = inspector.phase === "shoot" && !env.reducedMotion ? 2.5 : 0;
  if (!env.reducedMotion && !s.finished) for (const r of p.rollers) r.rotation.y += dt * 6;

  // 상자: 로트 번호로 맞춤
  const lots = new Set(s.boxes.boxes.map((b) => b.lot));
  for (const [lot, g] of p.boxes) {
    if (lots.has(lot)) continue;
    removeDoll(g);
    p.boxes.delete(lot);
  }
  for (const b of s.boxes.boxes) {
    let g = p.boxes.get(b.lot);
    if (!g) {
      g = makeLotBox();
      p.scene.add(g);
      p.boxes.set(b.lot, g);
    }
    g.position.set(b.x, BELT_TOP, 0);
  }

  // 인형: id 로 맞춤
  const want = placements(s);
  const ids = new Set(want.map((w) => w.id));
  for (const [id, g] of p.dolls) {
    if (ids.has(id)) continue;
    removeDoll(g);
    p.dolls.delete(id);
  }
  for (const w of want) {
    let g = p.dolls.get(w.id);
    if (!g || g.userData.defect !== w.defect || g.userData.kind !== w.kind) {
      if (g) removeDoll(g);
      g = makeDoll(w.kind, w.defect);
      g.userData.kind = w.kind;
      g.userData.defect = w.defect;
      p.scene.add(g);
      p.dolls.set(w.id, g);
    }
    g.position.set(...w.at);
    g.scale.setScalar(w.scale);
    g.userData.place = w.place;
  }
}

export function labels(p: LineParts, s: PlantState): Label[] {
  const n = (b: (typeof BINS)[number]) => s.inspector.bins[b].length;
  const shipped = n("common") + n("uncommon") + n("rare");
  const out: Label[] = [
    { key: "ok", text: `OK · 진열대 ${shipped}`, tone: "ok", at: [BIN_X.uncommon, 0.13, 0] },
    { key: "ng", text: `NG · 불량함 ${n("reject")}`, tone: "ng", at: [BIN_X.reject, 0.13, 0] },
    { key: "cam", text: "📷 비전 검사", tone: "info", at: [CAMERA.x, 0.09, 0.04] },
    { key: "crane", text: "🧸 인형뽑기", tone: "info", at: [0.74 + CRANE_OFFSET, 0.64, 0] },
    { key: "flow", text: "← 흐름", tone: "info", at: [0.5, 0.004, 0.13] },
    { key: "ax", text: "X+", tone: "axis", at: [AXES_AT[0] + AXIS_LEN + 0.03, AXES_AT[1], AXES_AT[2]], color: "#ef4444" },
    { key: "ay", text: "Y+ 위", tone: "axis", at: [AXES_AT[0], AXES_AT[1] + AXIS_LEN + 0.03, AXES_AT[2]], color: "#22c55e" },
    { key: "az", text: "Z+ 앞", tone: "axis", at: [AXES_AT[0], AXES_AT[1], AXES_AT[2] + AXIS_LEN + 0.04], color: "#3b82f6" },
  ];
  for (const b of s.boxes.boxes) out.push({ key: `lot${b.lot}`, text: `L-${b.lot}`, tone: "lot", at: [b.x, 0.12, 0.05] });
  return out;
}
