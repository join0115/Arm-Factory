/**
 * 인형뽑기(/crane) 3D 장면: 2D 그림과 같은 자리, 계산 상태(ArcadeState)를 매 프레임 옮겨 놓기만 함.
 *   크레인 → 출구 → 미끄럼틀 → 받침대 → 정리 로봇 → 진열대 3칸(희귀도별)
 */
import * as THREE from "three";
import { CHUTE_TIME, type ArcadeState } from "../../../lib/crane/arcade";
import { DEFAULT_CRANE as C } from "../../../lib/crane/crane";
import { type DollKind, PRIZES } from "../../../lib/crane/prizes";
import { SHELF_X, TRAY } from "../../../lib/crane/sorter";
import { DEFAULT_ARM, forwardKinematics } from "../../../lib/robotics/kinematics";
import type { Label } from "../Scene3D";
import {
  type ArmModel,
  type CabinetModel,
  MAT,
  type SignalTower,
  block,
  makeArm,
  makeAxes,
  makeCabinet,
  makeOpenBin,
  makeSafetyZone,
  makeSignalTower,
  setArmPose,
  setCrane,
  setSignal,
} from "../parts";
import { type Placement, SHOWN_PER_BIN, binSlot, clawDollAt, syncDolls } from "./dolls";

const KINDS: DollKind[] = ["common", "uncommon", "rare"];
const SHELF = { w: 0.1, h: 0.08, d: 0.1 };
const TRAY_HALF = 0.05;
const QUEUE_STEP = 0.025;
const AXES_AT: [number, number, number] = [-0.52, 0.002, 0.24];
const AXIS_LEN = 0.12;
const SIGNAL_AT: [number, number] = [0.22, -0.2];

export interface CraneParts {
  scene: THREE.Scene;
  arm: ArmModel;
  cabinet: CabinetModel;
  signal: SignalTower;
  dolls: Map<number, THREE.Group>; // 인형 id → 모형 (userData.place: 어디에 있는지)
}

export function build(scene: THREE.Scene): CraneParts {
  const zone = makeSafetyZone(0.66, 0.4);
  zone.position.x = -0.13;
  scene.add(zone);
  const axes = makeAxes(AXIS_LEN);
  axes.position.set(...AXES_AT);
  scene.add(axes);

  for (const k of KINDS) {
    const g = makeOpenBin(SHELF.w, SHELF.h, SHELF.d, "shelf");
    g.position.x = SHELF_X[k];
    scene.add(g);
  }

  // 받침대 (다리 둘) + 출구에서 받침대로 오는 미끄럼틀 판
  const tray = new THREE.Group();
  block(TRAY.x - TRAY_HALF, TRAY.x + TRAY_HALF, TRAY.y - 0.006, TRAY.y, -0.04, 0.04, MAT.alu, tray);
  for (const x of [TRAY.x - 0.04, TRAY.x + 0.04]) block(x - 0.003, x + 0.003, 0, TRAY.y - 0.006, -0.003, 0.003, MAT.alu, tray);
  const x0 = TRAY.x + TRAY_HALF, y0 = TRAY.y - 0.003, x1 = C.exitX, y1 = 0.004;
  const len = Math.hypot(x1 - x0, y1 - y0);
  const chute = block(-len / 2, len / 2, -0.002, 0.002, -0.035, 0.035, MAT.metal, tray);
  chute.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0);
  chute.rotation.z = Math.atan2(y1 - y0, x1 - x0);
  scene.add(tray);

  const signal = makeSignalTower();
  signal.root.position.set(SIGNAL_AT[0], 0, SIGNAL_AT[1]);
  scene.add(signal.root);
  const cabinet = makeCabinet(C, 0);
  scene.add(cabinet.root);
  const arm = makeArm();
  scene.add(arm.root);
  return { scene, arm, cabinet, signal, dolls: new Map() };
}

/** 지금 상태에서 보여야 할 인형들과 위치 (2D 그림과 같은 자리) */
function placements(s: ArcadeState): Placement[] {
  const out: Placement[] = [];
  const { game, chute, sorter } = s;
  const crane = game.crane;
  const doll = (id: number, kind: DollKind, at: [number, number, number], place: string, scale = 1) =>
    out.push({ id, kind, defect: "none", at, scale, place });
  for (const it of crane.pit) doll(it.id, game.kinds[it.id], [it.x, it.h / 2, it.z], "pit");
  if (crane.held) doll(crane.held.id, game.kinds[crane.held.id], clawDollAt(crane, C.railY, 0), "claw");
  for (const ch of chute) {
    const t = Math.min(1, ch.t / CHUTE_TIME);
    doll(ch.id, ch.kind, [C.exitX + (TRAY.x - C.exitX) * t, PRIZES[ch.kind].h / 2 + (TRAY.y + 0.004) * t, 0], "chute");
  }
  sorter.queue.forEach((q, i) => doll(q.id, q.kind, [TRAY.x + i * QUEUE_STEP, TRAY.y + PRIZES[q.kind].h / 2, 0], "tray"));
  if (sorter.held) {
    const fk = forwardKinematics(DEFAULT_ARM, sorter.q);
    doll(sorter.held.id, sorter.held.kind, [fk.x, fk.y, 0], "arm");
  }
  for (const k of KINDS) {
    sorter.shelves[k].slice(-SHOWN_PER_BIN).forEach((d, i) => doll(d.id, k, binSlot(SHELF_X[k], i), `shelf:${k}`, 0.026 / PRIZES[k].w));
  }
  return out;
}

export function update(p: CraneParts, s: ArcadeState): void {
  const { sorter, game } = s;
  setArmPose(p.arm, sorter.q, sorter.gripper, sorter.held ? PRIZES[sorter.held.kind].w : null);
  setCrane(p.cabinet, game.crane, C, 0);
  const busy = !game.over || s.chute.length > 0 || sorter.phase !== "wait";
  setSignal(p.signal, busy ? "run" : "idle");
  syncDolls(p.scene, p.dolls, placements(s));
}

export function labels(_p: CraneParts, s: ArcadeState): Label[] {
  const out: Label[] = KINDS.map((k) => ({
    key: `shelf-${k}`,
    text: `${PRIZES[k].rarity} ${s.sorter.shelves[k].length}`,
    tone: "ok" as const,
    at: [SHELF_X[k], 0.13, 0] as [number, number, number],
  }));
  out.push(
    { key: "tray", text: `받침대 · 대기 ${s.sorter.queue.length}`, tone: "info", at: [TRAY.x, 0.1, 0.05] },
    { key: "robot", text: "🤖 정리 로봇", tone: "info", at: [0, 0.5, 0] },
    { key: "crane", text: "🧸 인형뽑기", tone: "info", at: [0.74, 0.64, 0] },
    { key: "ax", text: "X+", tone: "axis", at: [AXES_AT[0] + AXIS_LEN + 0.03, AXES_AT[1], AXES_AT[2]], color: "#ef4444" },
    { key: "ay", text: "Y+ 위", tone: "axis", at: [AXES_AT[0], AXES_AT[1] + AXIS_LEN + 0.03, AXES_AT[2]], color: "#22c55e" },
    { key: "az", text: "Z+ 앞", tone: "axis", at: [AXES_AT[0], AXES_AT[1], AXES_AT[2] + AXIS_LEN + 0.04], color: "#3b82f6" },
  );
  return out;
}
