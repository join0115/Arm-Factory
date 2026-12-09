/**
 * 장면 공용: 인형 모형을 id 로 맞춤 (/line · /crane 이 같이 씀)
 *   같은 인형이 더미 → 집게 → … → 칸으로 옮겨 다녀도 모형 하나를 계속 씀.
 */
import * as THREE from "three";
import type { Defect, DollKind } from "../../../lib/crane/prizes";
import { makeDoll } from "../parts";

export interface Placement {
  id: number;
  kind: DollKind;
  defect: Defect;
  at: [number, number, number];
  scale: number;
  place: string;
}

/** 인형 모형 정리: 도형만 (재질은 부품끼리 공유) */
export function removeModel(g: THREE.Object3D) {
  g.removeFromParent();
  g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
}

/** want 에 있는 인형만 남기고 자리·크기 맞춤 */
export function syncDolls(scene: THREE.Scene, dolls: Map<number, THREE.Group>, want: Placement[]) {
  const ids = new Set(want.map((w) => w.id));
  for (const [id, g] of dolls) {
    if (ids.has(id)) continue;
    removeModel(g);
    dolls.delete(id);
  }
  for (const w of want) {
    let g = dolls.get(w.id);
    if (!g || g.userData.defect !== w.defect || g.userData.kind !== w.kind) {
      if (g) removeModel(g);
      g = makeDoll(w.kind, w.defect);
      g.userData.kind = w.kind;
      g.userData.defect = w.defect;
      scene.add(g);
      dolls.set(w.id, g);
    }
    g.position.set(...w.at);
    g.scale.setScalar(w.scale);
    g.userData.place = w.place;
  }
}

/** 크레인 집게에 매달린 인형 자리 (setCrane 과 같은 식) */
export function clawDollAt(c: { x: number; z: number; clawY: number; theta: number; thetaZ: number }, railY: number, offsetX: number): [number, number, number] {
  const L = railY - c.clawY;
  return [c.x + offsetX + L * Math.sin(c.theta), railY - L * Math.cos(c.theta) * Math.cos(c.thetaZ), c.z + L * Math.sin(c.thetaZ)];
}

/** 진열 칸 안 작은 인형 자리 (2D 와 같음: 3열, 마지막 6개) */
export const SHOWN_PER_BIN = 6;
export const binSlot = (cx: number, i: number): [number, number, number] => [cx - 0.03 + (i % 3) * 0.03, 0.017 + Math.floor(i / 3) * 0.03, 0];
