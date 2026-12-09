"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import type * as THREE from "three";
import { buildSafely } from "./buildSafely";
import styles from "./Scene3D.module.css";
import type { V3 } from "./stage";

export type LabelTone = "ok" | "ng" | "info" | "axis" | "lot";

export interface Label {
  key: string;
  text: string;
  tone: LabelTone;
  at: V3;
  color?: string;
}

export interface SceneEnv {
  reducedMotion: boolean;
}

/** 화면별 3D 장면 모듈 (동적 import 로 불러옴 — three 가 첫 화면 용량에 안 들어가게) */
export interface SceneModule<P, S> {
  build(scene: THREE.Scene): P;
  update(parts: P, state: S, dt: number, env: SceneEnv): void;
  labels?(parts: P, state: S): Label[];
  /** 끌 수 있는 손잡이 (있으면 그 근처를 눌렀을 때 화면 회전 대신 onPointer 로 끌기) */
  grabPoint?(parts: P, state: S): V3;
}

export type PointerKind = "down" | "move" | "up";
/** 마우스 광선: 카메라 위치에서 누른 화면 점을 향하는 방향 */
export interface PointerRay {
  origin: V3;
  dir: V3;
}

interface Props<P, S> {
  load: () => Promise<SceneModule<P, S>>;
  /** 매 프레임 최신 계산 상태 (React 다시 그리기 없이 읽음) */
  state: () => S;
  view: { target: V3; camera: V3 };
  /** 불러오기 실패·WebGL 없음 → 2D로 */
  onFail: () => void;
  /** 3D가 준비될 때까지 보여 줄 것 (2D 보기) */
  fallback: ReactNode;
  ariaLabel: string;
  /** 손잡이를 끌 때 (down 에서 false 를 돌려주면 끌기 안 함, 화면 회전도 안 함) */
  onPointer?: (kind: PointerKind, ray: PointerRay) => boolean | void;
}

/**
 * 3D 장면 칸: three 와 장면 모듈을 페이지가 뜬 뒤 불러와 반복 그리기.
 * 계산 상태는 state() 로 매 프레임 읽고 update 에 그대로 넘김 (3D 전용 움직임 없음)
 */
export default function Scene3D<P, S>({ load, state, view, onFail, fallback, ariaLabel, onPointer }: Props<P, S>) {
  const hostRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  // 바뀌어도 장면을 다시 만들지 않도록 최신 값만 ref 로
  const latest = useRef({ load, state, onFail, view, onPointer });
  useEffect(() => {
    latest.current = { load, state, onFail, view, onPointer };
  });

  useEffect(() => {
    const host = hostRef.current;
    const labelHost = labelsRef.current;
    if (!host || !labelHost) return;
    let alive = true;
    let raf = 0;
    let cleanup = () => {};

    (async () => {
      try {
        const [{ createStage }, { isGrab, toScreen }, THREE, mod] = await Promise.all([
          import("./stage"),
          import("./labels"),
          import("three"),
          latest.current.load(),
        ]);
        if (!alive) return;
        const stage = createStage(host, latest.current.view);
        const parts = buildSafely(stage, (scene) => mod.build(scene)); // 실패하면 무대 정리 후 2D 로
        const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
        const els = new Map<string, HTMLDivElement>();
        const v = new THREE.Vector3();
        let last = performance.now();

        // ── 손잡이 끌기: 캔버스보다 먼저(capture) 받아서, 잡았으면 화면 회전을 끔 ──
        const raycaster = new THREE.Raycaster();
        const ndc = new THREE.Vector2();
        let dragging: number | null = null;
        const rayAt = (e: PointerEvent): PointerRay => {
          const r = host.getBoundingClientRect();
          ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
          raycaster.setFromCamera(ndc, stage.camera);
          const { origin: o, direction: d } = raycaster.ray;
          return { origin: [o.x, o.y, o.z], dir: [d.x, d.y, d.z] };
        };
        const down = (e: PointerEvent) => {
          const cb = latest.current.onPointer;
          if (!cb || !mod.grabPoint || dragging !== null) return;
          const r = host.getBoundingClientRect();
          v.set(...mod.grabPoint(parts, latest.current.state())).project(stage.camera);
          if (!isGrab({ x: e.clientX - r.left, y: e.clientY - r.top }, toScreen(v, r.width, r.height))) return;
          if (cb("down", rayAt(e)) === false) return;
          dragging = e.pointerId;
          stage.controls.enabled = false;
          host.setPointerCapture(e.pointerId);
          e.stopPropagation();
        };
        const move = (e: PointerEvent) => {
          if (e.pointerId !== dragging) return;
          latest.current.onPointer?.("move", rayAt(e));
        };
        const up = (e: PointerEvent) => {
          if (e.pointerId !== dragging) return;
          dragging = null;
          stage.controls.enabled = true;
          latest.current.onPointer?.("up", rayAt(e));
        };
        host.addEventListener("pointerdown", down, true);
        host.addEventListener("pointermove", move);
        host.addEventListener("pointerup", up);
        host.addEventListener("pointercancel", up);

        const frame = (now: number) => {
          const dt = Math.min((now - last) / 1000, 0.1);
          last = now;
          const s = latest.current.state();
          mod.update(parts, s, dt, { reducedMotion: motion.matches });
          stage.render();
          if (mod.labels) {
            const w = host.clientWidth;
            const h = host.clientHeight;
            const seen = new Set<string>();
            for (const l of mod.labels(parts, s)) {
              seen.add(l.key);
              let el = els.get(l.key);
              if (!el) {
                el = document.createElement("div");
                labelHost.appendChild(el);
                els.set(l.key, el);
              }
              el.className = `${styles.tag} ${styles[l.tone]}`;
              if (el.textContent !== l.text) el.textContent = l.text;
              el.style.color = l.color ?? "";
              v.set(...l.at).project(stage.camera);
              const p = toScreen(v, w, h);
              el.style.display = p.visible ? "" : "none";
              el.style.transform = `translate(${p.left}px, ${p.top}px) translate(-50%, -100%)`;
            }
            for (const [k, el] of els) {
              if (!seen.has(k)) {
                el.remove();
                els.delete(k);
              }
            }
          }
          raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        setReady(true);
        cleanup = () => {
          cancelAnimationFrame(raf);
          host.removeEventListener("pointerdown", down, true);
          host.removeEventListener("pointermove", move);
          host.removeEventListener("pointerup", up);
          host.removeEventListener("pointercancel", up);
          for (const el of els.values()) el.remove();
          stage.dispose();
        };
      } catch (err) {
        if (!alive) return;
        console.warn("[3D] 불러오기 실패 → 2D로", err);
        latest.current.onFail();
      }
    })();

    return () => {
      alive = false;
      cleanup();
    };
  }, []);

  return (
    <div className={styles.wrap}>
      {!ready && <div className={styles.fallback}>{fallback}</div>}
      <div ref={hostRef} className={styles.host} role="img" aria-label={ariaLabel} />
      <div ref={labelsRef} className={styles.labels} aria-hidden="true" />
    </div>
  );
}
