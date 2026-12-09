/**
 * 3D 기본 무대: 렌더러·카메라·조명·바닥·격자·마우스 회전 — 시안(simulator-layout.html) 값
 * WebGL을 쓸 수 없으면 createStage 가 예외를 던짐 → 화면은 2D로
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { disposeGroup } from "./dispose";

export type V3 = [number, number, number];

export interface StageOptions {
  target: V3;
  camera: V3;
}

export interface Stage {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  renderer: THREE.WebGLRenderer;
  render(): void;
  resize(): void;
  dispose(): void;
}

export const SIM_BG = 0x0f1216;

export function createStage(host: HTMLElement, opts: StageOptions): Stage {
  const small = window.matchMedia("(max-width: 900px)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  host.appendChild(renderer.domElement);
  renderer.domElement.style.display = "block";

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SIM_BG);
  scene.fog = new THREE.Fog(SIM_BG, 3, 7);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 50);
  camera.position.set(...opts.camera);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...opts.target);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.49; // 바닥 아래로 못 감
  controls.minDistance = 0.3;
  controls.maxDistance = 4;

  scene.add(new THREE.HemisphereLight(0xcfd8e6, 0x1a1d22, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(1.2, 2.2, 1.4);
  sun.castShadow = true;
  const sm = small ? 1024 : 2048;
  sun.shadow.mapSize.set(sm, sm);
  Object.assign(sun.shadow.camera, { left: -1.2, right: 1.8, top: 1.2, bottom: -1.2, near: 0.5, far: 6 });
  scene.add(sun);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 4), new THREE.MeshStandardMaterial({ color: 0x1b1f25, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.x = 0.4;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(4, 40, 0x39414c, 0x262c34); // 0.1m 칸
  grid.position.set(0.4, 0.0005, 0);
  scene.add(grid);

  const resize = () => {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  return {
    scene,
    camera,
    controls,
    renderer,
    render() {
      controls.update();
      renderer.render(scene, camera);
    },
    resize,
    dispose() {
      ro.disconnect();
      controls.dispose();
      disposeGroup(scene);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
