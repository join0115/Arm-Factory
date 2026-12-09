import type * as THREE from "three";

/** 묶음 안 모든 도형·재질을 한 번씩 정리 (GPU 메모리 반납). 공유된 것도 한 번만 */
export function disposeGroup(root: THREE.Object3D): void {
  const geos = new Set<{ dispose(): void }>();
  const mats = new Set<{ dispose(): void }>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) geos.add(m.geometry);
    if (m.material) for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
  });
  for (const g of geos) g.dispose();
  for (const x of mats) x.dispose();
}
