/**
 * 로봇팔(/) 3D 장면: 팔은 z = 0 평면에서 움직임 (2D 화면과 같은 x·y).
 *   티칭 포인트·경로 미리보기·끝점 자취·도달 범위도 같은 평면에 그림. 계산 상태를 옮기기만 함.
 */
import * as THREE from "three";
import { DEFAULT_ARM as ARM, type Joints, PHI_DOWN, fixedOrientationWorkspace, forwardKinematics, maxReach } from "../../../lib/robotics/kinematics";
import type { Gripper, PreviewSegment } from "../../../lib/robotics/program";
import type { Label } from "../Scene3D";
import type { V3 } from "../stage";
import { type ArmModel, makeArm, makeAxes, mesh, setArmPose } from "../parts";

type Vec2 = { x: number; y: number };

/** 화면이 매 프레임 넘겨 주는 상태 */
export interface ArmView {
  q: Joints;
  gripper: Gripper;
  points: Vec2[]; // 티칭 포인트 끝점 위치
  active: number | null; // 재생 중 향하는 포인트
  error: number | null; // 갈 수 없는 포인트
  preview: PreviewSegment[];
  trail: Vec2[];
  mode: "down" | "lock" | "free";
  target?: Vec2 | null; // 닿지 않는 목표 (빨간 고리)
}

const TRAIL_CAP = 256;
const WS_DOWN = fixedOrientationWorkspace(ARM, PHI_DOWN);
const REACH = maxReach(ARM);
const COLOR = { reach: 0x60a5fa, danger: 0xf87171, ok: 0x4ade80, trail: 0x3b82f6 };
const MARK = {
  normal: new THREE.MeshStandardMaterial({ color: 0x0f1216, emissive: COLOR.reach, emissiveIntensity: 0.25 }),
  active: new THREE.MeshStandardMaterial({ color: COLOR.reach, emissive: COLOR.reach, emissiveIntensity: 0.8 }),
  error: new THREE.MeshStandardMaterial({ color: COLOR.danger, emissive: COLOR.danger, emissiveIntensity: 0.8 }),
};
const MARK_GEO = new THREE.SphereGeometry(0.012, 16, 12);

export interface ArmParts {
  scene: THREE.Scene;
  arm: ArmModel;
  markers: THREE.Mesh[];
  paths: THREE.Group;
  pathsSrc: PreviewSegment[] | null;
  trail: THREE.Line;
  downZone: THREE.Mesh;
  target: THREE.Mesh;
}

function arcLine(cx: number, cy: number, r: number, a0: number, a1: number, color: number, dashed: boolean): THREE.Line {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 96; i++) {
    const a = a0 + ((a1 - a0) * i) / 96;
    pts.push(new THREE.Vector3(cx + r * Math.cos(a), cy + r * Math.sin(a), 0));
  }
  const mat = dashed
    ? new THREE.LineDashedMaterial({ color, dashSize: 0.02, gapSize: 0.015, transparent: true, opacity: 0.7 })
    : new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.7 });
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
  line.computeLineDistances();
  return line;
}

export function build(scene: THREE.Scene): ArmParts {
  // 팔이 움직이는 평면(z = 0)의 5cm 격자
  const grid = new THREE.GridHelper(1.4, 28, 0x2a313a, 0x1d232b);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(0, 0.7, -0.003);
  scene.add(grid);
  const axes = makeAxes(0.1);
  axes.position.set(-0.6, 0.002, 0.15);
  scene.add(axes);

  scene.add(arcLine(ARM.base.x, ARM.base.y, REACH, 0, Math.PI, COLOR.reach, true)); // 최대 도달 거리
  const downZone = mesh(
    new THREE.RingGeometry(WS_DOWN.rMin, WS_DOWN.rMax, 96),
    new THREE.MeshBasicMaterial({ color: COLOR.ok, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }),
    WS_DOWN.center.x,
    WS_DOWN.center.y,
    -0.001,
    scene,
  );
  downZone.castShadow = downZone.receiveShadow = false;

  const paths = new THREE.Group();
  scene.add(paths);
  const tg = new THREE.BufferGeometry();
  tg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRAIL_CAP * 3), 3));
  tg.setDrawRange(0, 0);
  const trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ color: COLOR.trail, transparent: true, opacity: 0.8 }));
  trail.frustumCulled = false;
  scene.add(trail);

  const target = mesh(new THREE.TorusGeometry(0.014, 0.002, 8, 32), new THREE.MeshBasicMaterial({ color: COLOR.danger }), 0, 0, 0, scene);
  target.visible = false;

  const arm = makeArm();
  scene.add(arm.root);
  return { scene, arm, markers: [], paths, pathsSrc: null, trail, downZone, target };
}

function rebuildPaths(p: ArmParts, preview: PreviewSegment[]) {
  for (const c of [...p.paths.children]) {
    const l = c as THREE.Line;
    l.geometry.dispose();
    (l.material as THREE.Material).dispose();
    p.paths.remove(l);
  }
  for (const seg of preview) {
    // PTP 는 점선(끝점이 휘어 감), LIN 은 실선, 갈 수 없는 구간은 빨간 점선 (2D 와 같음)
    const dashed = !seg.ok || seg.motion === "PTP";
    const color = seg.ok ? COLOR.reach : COLOR.danger;
    const mat = dashed
      ? new THREE.LineDashedMaterial({ color, dashSize: 0.012, gapSize: 0.012, transparent: true, opacity: seg.ok ? 0.6 : 0.95 })
      : new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.6 });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(seg.points.map((v) => new THREE.Vector3(v.x, v.y, 0))), mat);
    line.computeLineDistances();
    p.paths.add(line);
  }
  p.pathsSrc = preview;
}

export function update(p: ArmParts, v: ArmView): void {
  setArmPose(p.arm, v.q, v.gripper, null);
  p.downZone.visible = v.mode === "down";

  while (p.markers.length > v.points.length) p.markers.pop()!.removeFromParent();
  while (p.markers.length < v.points.length) p.markers.push(mesh(MARK_GEO, MARK.normal, 0, 0, 0, p.scene));
  v.points.forEach((pt, i) => {
    const m = p.markers[i];
    m.position.set(pt.x, pt.y, 0);
    m.material = v.error === i ? MARK.error : v.active === i ? MARK.active : MARK.normal;
  });

  if (p.pathsSrc !== v.preview) rebuildPaths(p, v.preview);

  const n = Math.min(v.trail.length, TRAIL_CAP);
  const attr = p.trail.geometry.getAttribute("position") as THREE.BufferAttribute;
  const from = v.trail.length - n;
  for (let i = 0; i < n; i++) attr.setXYZ(i, v.trail[from + i].x, v.trail[from + i].y, 0);
  attr.needsUpdate = true;
  p.trail.geometry.setDrawRange(0, n);

  p.target.visible = !!v.target;
  if (v.target) p.target.position.set(v.target.x, v.target.y, 0);
}

/** 끌기 손잡이 = 팔 끝 (Scene3D 가 화면 거리로 잡았는지 판단) */
export function grabPoint(_p: ArmParts, v: ArmView): V3 {
  const fk = forwardKinematics(ARM, v.q);
  return [fk.x, fk.y, 0];
}

export function labels(_p: ArmParts, v: ArmView): Label[] {
  const out: Label[] = v.points.map((pt, i) => ({
    key: `pt${i}`,
    text: v.error === i ? `⛔ P${i + 1}` : v.active === i ? `▶ P${i + 1}` : `P${i + 1}`,
    tone: v.error === i ? "ng" : "info",
    at: [pt.x, pt.y + 0.03, 0] as V3,
  }));
  out.push(
    { key: "reach", text: `최대 도달 ${Math.round(REACH * 1000)}mm`, tone: "info", at: [ARM.base.x + REACH * 0.72, ARM.base.y + REACH * 0.72, 0] },
    { key: "ax", text: "X+", tone: "axis", at: [-0.47, 0.002, 0.15], color: "#ef4444" },
    { key: "ay", text: "Y+ 위", tone: "axis", at: [-0.6, 0.13, 0.15], color: "#22c55e" },
    { key: "az", text: "Z+ 앞", tone: "axis", at: [-0.6, 0.002, 0.28], color: "#3b82f6" },
  );
  return out;
}
