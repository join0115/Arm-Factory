/**
 * 공장(/factory) 3D 장면: 2D 그림과 같은 자리, 계산 상태(FactoryState)를 매 프레임 옮겨 놓기만 함.
 *   오른쪽 투입구 → 컨베이어 → 카메라(위에서 촬영) → 센서에서 멈춤 → 로봇팔 → 정상/불량 상자
 */
import * as THREE from "three";
import { type FactoryState, POSES } from "../../../lib/factory/factory";
import { DEFAULT_LINE as LINE, type Part } from "../../../lib/factory/line";
import { DEFAULT_ARM, forwardKinematics } from "../../../lib/robotics/kinematics";
import type { Label, SceneEnv } from "../Scene3D";
import {
  type ArmModel,
  BELT_TOP,
  MAT,
  type SignalTower,
  block,
  makeArm,
  makeAxes,
  makeConveyor,
  makeOpenBin,
  makeSafetyZone,
  makeSignalTower,
  mesh,
  setArmPose,
  setSignal,
} from "../parts";
import { removeModel } from "./dolls";

const BELT = { left: 0.27, right: 0.78 };
const BIN = { w: 0.12, h: 0.08, d: 0.12 };
const BINS = [
  { key: "ok" as const, x: POSES.aboveOk.x, label: "정상" },
  { key: "ng" as const, x: POSES.aboveNg.x, label: "불량" },
];
const BIN_SHOWN = 10;
const MINI = 0.018; // 상자 안 작은 부품 (2D 와 같음)
const CAMERA_Y = 0.2;
const FLASH_TIME = 0.25;
const AXES_AT: [number, number, number] = [-0.52, 0.002, 0.24];
const AXIS_LEN = 0.12;
const SIGNAL_AT: [number, number] = [0.22, -0.2];
const SENSOR_ON = 0xfb923c;

export interface FactoryParts {
  scene: THREE.Scene;
  arm: ArmModel;
  rollers: THREE.Mesh[];
  flash: THREE.PointLight;
  signal: SignalTower;
  sensor: THREE.Mesh;
  sensorOn: () => boolean;
  parts: Map<number, THREE.Mesh>; // 부품 id → 모형 (userData.place: 어디에 있는지)
  shot: { id: number; at: number }; // 마지막 촬영 (번쩍임 시간)
}

/** 부품 모형: 위에서 본 정사각형(깨진 모서리는 잘라냄, 카메라 이미지와 같은 모서리 번호)을 위로 세운 기둥 */
function makePart(part: Part): THREE.Mesh {
  const h = LINE.partSize / 2;
  // 모서리 0=왼쪽 위(안쪽), 1=오른쪽 위, 2=오른쪽 아래(앞쪽), 3=왼쪽 아래 — (x, z)
  const corners: [number, number][] = [[-h, -h], [h, -h], [h, h], [-h, h]];
  const k = part.chip ? part.chip.size * LINE.partSize : 0;
  const pts: [number, number][] = [];
  corners.forEach(([x, z], i) => {
    if (part.chip?.corner !== i) return void pts.push([x, z]);
    const prev = corners[(i + 3) % 4], next = corners[(i + 1) % 4];
    const toward = (p: [number, number]): [number, number] => [x + Math.sign(p[0] - x) * k, z + Math.sign(p[1] - z) * k];
    pts.push(toward(prev), toward(next));
  });
  // 모양은 (x, -z) 평면에 그리고, x 축으로 -90° 돌리면 (x, z) 바닥면 + 높이 y 가 됨
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: LINE.partSize, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -h, 0);
  const color = new THREE.Color().setHSL(part.hue / 360, 0.65, 0.5);
  const m = mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1 }));
  m.userData.id = part.id;
  return m;
}

function removePart(m: THREE.Mesh) {
  removeModel(m);
  (m.material as THREE.Material).dispose(); // 부품마다 색이 달라 재질도 각자
}

export function build(scene: THREE.Scene): FactoryParts {
  const zone = makeSafetyZone(0.72, 0.4);
  zone.position.x = -0.08;
  scene.add(zone);
  const axes = makeAxes(AXIS_LEN);
  axes.position.set(...AXES_AT);
  scene.add(axes);

  for (const b of BINS) {
    const g = makeOpenBin(BIN.w, BIN.h, BIN.d, b.key === "ng" ? "reject" : "shelf");
    g.position.x = b.x;
    scene.add(g);
  }

  // 컨베이어: 윗면이 계산의 벨트 높이(beltY)에 오도록 받침 위에 올림
  const conveyor = makeConveyor(BELT.left, BELT.right);
  conveyor.root.position.y = LINE.beltY - BELT_TOP;
  scene.add(conveyor.root);
  for (const x of [BELT.left + 0.03, BELT.right - 0.03]) {
    for (const z of [-0.06, 0.06]) block(x - 0.004, x + 0.004, 0, LINE.beltY - BELT_TOP, z - 0.004, z + 0.004, MAT.alu, scene);
  }

  // 광센서 (벨트 앞쪽 옆, 부품이 멈추면 켜짐)
  const sensor = mesh(
    new THREE.BoxGeometry(0.014, 0.014, 0.014),
    new THREE.MeshStandardMaterial({ color: 0x59616b, emissive: SENSOR_ON, emissiveIntensity: 0 }),
    LINE.sensorX,
    LINE.beltY + 0.01,
    0.085,
    scene,
  );

  // 위에서 내려다보는 카메라 (기둥 + 팔 + 몸체 + 렌즈) + 촬영 조명
  const cam = new THREE.Group();
  block(LINE.cameraX - 0.004, LINE.cameraX + 0.004, 0, CAMERA_Y + 0.05, -0.13, -0.122, MAT.alu, cam);
  block(LINE.cameraX - 0.004, LINE.cameraX + 0.004, CAMERA_Y + 0.042, CAMERA_Y + 0.05, -0.13, 0, MAT.alu, cam);
  block(LINE.cameraX - 0.016, LINE.cameraX + 0.016, CAMERA_Y, CAMERA_Y + 0.042, -0.016, 0.016, MAT.dark, cam);
  mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.008, 20), MAT.lens, LINE.cameraX, CAMERA_Y - 0.003, 0, cam);
  const flash = new THREE.PointLight(0x9fd0ff, 0, 0.5);
  flash.position.set(LINE.cameraX, CAMERA_Y - 0.03, 0);
  cam.add(flash);
  scene.add(cam);

  const signal = makeSignalTower();
  signal.root.position.set(SIGNAL_AT[0], 0, SIGNAL_AT[1]);
  scene.add(signal.root);
  const arm = makeArm();
  scene.add(arm.root);

  const sensorMat = sensor.material as THREE.MeshStandardMaterial;
  return {
    scene,
    arm,
    rollers: conveyor.rollers,
    flash,
    signal,
    sensor,
    sensorOn: () => sensorMat.emissiveIntensity > 0,
    parts: new Map(),
    shot: { id: -1, at: -Infinity },
  };
}

interface Placement {
  part: Part;
  at: [number, number, number];
  scale: number;
  place: string;
}

function placements(s: FactoryState): Placement[] {
  const out: Placement[] = s.line.parts.map((part) => ({ part, at: [part.x, LINE.beltY + LINE.partSize / 2, 0], scale: 1, place: "belt" }));
  if (s.cell.held) {
    const fk = forwardKinematics(DEFAULT_ARM, s.cell.q);
    out.push({ part: s.cell.held.part, at: [fk.x, fk.y, 0], scale: 1, place: "arm" });
  }
  for (const b of BINS) {
    s.bins[b.key].slice(-BIN_SHOWN).forEach((it, i) => {
      const col = i % 5, row = Math.floor(i / 5);
      const x = b.x - BIN.w / 2 + 0.012 + col * (MINI + 0.003) + MINI / 2;
      const y = 0.004 + row * (MINI + 0.003) + MINI / 2;
      out.push({ part: it.part, at: [x, y, 0], scale: MINI / LINE.partSize, place: `bin:${b.key}` });
    });
  }
  return out;
}

export function update(p: FactoryParts, s: FactoryState, dt: number, env: SceneEnv): void {
  setArmPose(p.arm, s.cell.q, s.cell.gripper, s.cell.held ? LINE.partSize : null);
  setSignal(p.signal, s.time === 0 ? "idle" : "run");
  const atSensor = s.line.parts[0]?.x === LINE.sensorX;
  (p.sensor.material as THREE.MeshStandardMaterial).emissiveIntensity = atSensor ? 1.2 : 0;
  if (s.lastShot && s.lastShot.partId !== p.shot.id) p.shot = { id: s.lastShot.partId, at: s.time };
  p.flash.intensity = !env.reducedMotion && s.time - p.shot.at < FLASH_TIME ? 2.5 : 0;
  if (!env.reducedMotion && s.line.moving) for (const r of p.rollers) r.rotation.y += dt * 6;

  const want = placements(s);
  const ids = new Set(want.map((w) => w.part.id));
  for (const [id, m] of p.parts) {
    if (ids.has(id)) continue;
    removePart(m);
    p.parts.delete(id);
  }
  for (const w of want) {
    let m = p.parts.get(w.part.id);
    if (!m) {
      m = makePart(w.part);
      p.scene.add(m);
      p.parts.set(w.part.id, m);
    }
    m.position.set(...w.at);
    m.scale.setScalar(w.scale);
    m.userData.place = w.place;
  }
}

export function labels(_p: FactoryParts, s: FactoryState): Label[] {
  return [
    ...BINS.map((b) => ({ key: b.key, text: `${b.label} ${s.bins[b.key].length}`, tone: b.key === "ok" ? ("ok" as const) : ("ng" as const), at: [b.x, 0.14, 0] as [number, number, number] })),
    { key: "cam", text: "📷 비전 카메라", tone: "info", at: [LINE.cameraX, CAMERA_Y + 0.09, 0] },
    { key: "sensor", text: "센서", tone: "info", at: [LINE.sensorX, LINE.beltY + 0.04, 0.1] },
    { key: "inlet", text: "← 투입", tone: "info", at: [LINE.spawnX, LINE.beltY + 0.08, 0] },
    { key: "ax", text: "X+", tone: "axis", at: [AXES_AT[0] + AXIS_LEN + 0.03, AXES_AT[1], AXES_AT[2]], color: "#ef4444" },
    { key: "ay", text: "Y+ 위", tone: "axis", at: [AXES_AT[0], AXES_AT[1] + AXIS_LEN + 0.03, AXES_AT[2]], color: "#22c55e" },
    { key: "az", text: "Z+ 앞", tone: "axis", at: [AXES_AT[0], AXES_AT[1], AXES_AT[2] + AXIS_LEN + 0.04], color: "#3b82f6" },
  ];
}
