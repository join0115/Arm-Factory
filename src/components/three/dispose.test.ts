import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { disposeGroup } from "./dispose";

describe("3D 정리 (페이지를 오가도 메모리가 쌓이지 않게)", () => {
  it("모든 도형·재질을 한 번씩 정리 (공유 재질도 한 번)", () => {
    const g = new THREE.Group();
    const m1 = new THREE.MeshStandardMaterial();
    const m2 = new THREE.MeshStandardMaterial();
    const geos = [new THREE.BoxGeometry(), new THREE.SphereGeometry(), new THREE.BoxGeometry()];
    const inner = new THREE.Group();
    g.add(new THREE.Mesh(geos[0], m1), inner);
    inner.add(new THREE.Mesh(geos[1], m1), new THREE.Mesh(geos[2], m2));
    const gs = geos.map((x) => vi.spyOn(x, "dispose"));
    const ms = [vi.spyOn(m1, "dispose"), vi.spyOn(m2, "dispose")];
    disposeGroup(g);
    for (const s of gs) expect(s).toHaveBeenCalledTimes(1);
    for (const s of ms) expect(s).toHaveBeenCalledTimes(1);
  });

  it("선(LineSegments)과 재질 배열도 정리", () => {
    const g = new THREE.Group();
    const lg = new THREE.BufferGeometry();
    const lm = new THREE.LineBasicMaterial();
    const a = new THREE.MeshBasicMaterial();
    const b = new THREE.MeshBasicMaterial();
    g.add(new THREE.LineSegments(lg, lm), new THREE.Mesh(new THREE.BoxGeometry(), [a, b]));
    const spies = [lg, lm, a, b].map((x) => vi.spyOn(x, "dispose"));
    disposeGroup(g);
    for (const s of spies) expect(s).toHaveBeenCalledTimes(1);
  });
});
