"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type FailReason,
  type Joints,
  DEFAULT_ARM,
  PHI_DOWN,
  SINGULARITY_THRESHOLD,
  deg,
  fixedOrientationWorkspace,
  forwardKinematics,
  inverseKinematics,
  inverseKinematicsFixedOrientation,
  inverseKinematicsPosition,
  jointPositions,
  manipulability,
  maxReach,
  planDrag,
  toDeg,
} from "@/lib/robotics/kinematics";
import { sampleTransition, transitionDuration, transitionPath } from "@/lib/robotics/motion";
import { type View, fitView, screenToWorld, worldToScreen } from "@/lib/robotics/view";
import styles from "./ArmLab.module.css";
import SimulatorShell from "./sim/SimulatorShell";
import sim from "./sim/SimPanel.module.css";
import Scene3D, { type PointerKind, type PointerRay } from "./three/Scene3D";
import type { ArmView } from "./three/scenes/armScene";
import { rayToPlaneZ0 } from "@/lib/robotics/pick";
import { armChips } from "@/lib/robotics/simStatus";
import { DEFAULT_LIMITS, type Gripper, previewPath } from "@/lib/robotics/program";
import { type SpeedSample, pushSample } from "@/lib/robotics/speedLog";
import SpeedChart, { SPEED_WINDOW } from "./SpeedChart";
import TeachPendant from "./TeachPendant";
import { type PlaybackFrame, usePlayback } from "./usePlayback";
import { useTeachProgram } from "./useTeachProgram";

const ARM = DEFAULT_ARM;
const HOME: Joints = [deg(70), deg(-100), deg(-60)];
const WORLD = { minX: -0.72, maxX: 0.72, minY: -0.08, maxY: 0.72 };
const JOINT_NAMES = ["어깨 J1", "팔꿈치 J2", "손목 J3"];
const TRAIL_MAX = 120;
const GRAB_RADIUS_PX = 28;
const NEAR_LIMIT = deg(3);

type Status = { kind: "ok" } | { kind: FailReason };
const TILT_NOTICE = deg(1);

/** 반대편으로 넘어갈 때 등 '자세 전환' 애니메이션 상태 */
type Transition = { from: Joints; path: Joints[]; start: number; duration: number };

/** 드래그할 때 그리퍼 방향을 어떻게 할지 */
type GripMode = "down" | "lock" | "free";
const GRIP_MODES: { id: GripMode; label: string; desc: string }[] = [
  {
    id: "down",
    label: "⬇ 수직 잡기",
    desc: "그리퍼가 바로 아래(-90°)를 향해요. 반대편으로 넘어가거나 수직이 불가능한 곳에선 잠깐 기울었다가 다시 수직으로 돌아와요.",
  },
  { id: "lock", label: "🔒 각도 유지", desc: "드래그를 시작할 때의 그리퍼 방향을 그대로 유지해요." },
  { id: "free", label: "↔ 자유", desc: "위치만 맞추고 방향은 관절이 가장 적게 움직이는 쪽으로." },
];
const WS_DOWN = fixedOrientationWorkspace(ARM, PHI_DOWN);

const loadArmScene = () => import("./three/scenes/armScene");
const VIEW_3D = { target: [0, 0.3, 0] as [number, number, number], camera: [0.25, 0.81, 1.58] as [number, number, number] };
const HINTS = ["팔 끝(점선 원)을 끌면 따라와요", "빈 곳 왼쪽 드래그: 회전", "오른쪽 드래그: 이동", "휠: 확대"];

function cssVar(el: Element, name: string) {
  return getComputedStyle(el).getPropertyValue(name).trim();
}

export default function ArmLab() {
  const [wrapEl, setWrapEl] = useState<HTMLDivElement | null>(null); // 2D 보기 칸 (3D/2D 전환으로 다시 생길 수 있음)
  const [can3d, setCan3d] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<View | null>(null);
  const trailRef = useRef<{ x: number; y: number }[]>([]);
  const draggingRef = useRef(false);

  const [q, setQ] = useState<Joints>(HOME);
  const [mode, setMode] = useState<GripMode>("down");
  const modeRef = useRef<GripMode>("down");
  const lockPhiRef = useRef(PHI_DOWN);
  const qRef = useRef<Joints>(HOME);
  useEffect(() => {
    qRef.current = q;
  }, [q]);
  const [status, setStatus] = useState<Status>({ kind: "ok" });
  const [tilt, setTilt] = useState(0);
  const [transitioning, setTransitioning] = useState(false);
  const transitionRef = useRef<Transition | null>(null);
  const pendingTargetRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const [target, setTarget] = useState<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState({ w: 800, h: 480 });

  // ── 티칭 프로그램 (저장한 위치 목록, 브라우저에 자동 저장) ──
  const program = useTeachProgram();
  const saveCurrentPoint = () => {
    const [a, b, c] = qRef.current;
    program.commit([
      ...program.points,
      { id: program.newId(), q: [a, b, c], motion: "PTP", speed: 100, gripper: "open" },
    ]);
  };

  // ── 재생 ──
  const [loop, setLoop] = useState(false);
  const [gripper, setGripper] = useState<Gripper>("open");
  const [speedLog, setSpeedLog] = useState<SpeedSample[]>([]); // 재생 중 관절 속도 (속도 그래프)
  const getStart = useCallback(() => qRef.current, []);
  const onFrame = useCallback((f: PlaybackFrame) => {
    qRef.current = f.q;
    setQ(f.q);
    setGripper(f.gripper);
    setSpeedLog((log) => pushSample(log, { t: f.t, qd: f.qd }, SPEED_WINDOW));
  }, []);
  const pb = usePlayback({ arm: ARM, limits: DEFAULT_LIMITS, points: program.points, loop, getStart, onFrame });
  const busy = pb.status !== "idle"; // 재생·일시정지 중에는 손 조작 잠금
  const activePoint = pb.active;
  const errorPoint = pb.error?.index ?? null;
  // 캔버스 경로 미리보기 (재생과 같은 계산) — 목록·반복이 바뀔 때만 다시 계산
  const preview = useMemo(() => previewPath(ARM, program.points, DEFAULT_LIMITS, loop), [program.points, loop]);
  const pointPositions = useMemo(() => program.points.map((p) => forwardKinematics(ARM, p.q)), [program.points]);

  const pose = forwardKinematics(ARM, q);
  const m = manipulability(q);
  const nearLimit = q.map(
    (qi, i) => qi - ARM.limits[i][0] < NEAR_LIMIT || ARM.limits[i][1] - qi < NEAR_LIMIT,
  );

  // ── 캔버스 크기: 장면 칸을 꽉 채움 ──
  useEffect(() => {
    if (!wrapEl) return;
    const ro = new ResizeObserver(([entry]) => {
      setSize({ w: Math.round(entry.contentRect.width), h: Math.round(entry.contentRect.height) });
    });
    ro.observe(wrapEl);
    return () => ro.disconnect();
  }, [wrapEl]);

  // ── 끝점 자취 ──
  useEffect(() => {
    const trail = trailRef.current;
    trail.push({ x: pose.x, y: pose.y });
    if (trail.length > TRAIL_MAX) trail.shift();
  }, [pose.x, pose.y]);

  // ── 그리기 ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.w * dpr;
    canvas.height = size.h * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const view = fitView(size.w, size.h, WORLD);
    viewRef.current = view;
    const S = (p: { x: number; y: number }) => worldToScreen(view, p);
    const c = {
      bg: cssVar(canvas, "--canvas-bg"),
      grid: cssVar(canvas, "--canvas-grid"),
      text: cssVar(canvas, "--muted"),
      reach: cssVar(canvas, "--reach"),
      link: [cssVar(canvas, "--link-1"), cssVar(canvas, "--link-2"), cssVar(canvas, "--link-3")],
      joint: cssVar(canvas, "--joint"),
      trail: cssVar(canvas, "--trail"),
      warn: cssVar(canvas, "--warn"),
      danger: cssVar(canvas, "--danger"),
      ok: cssVar(canvas, "--ok"),
    };

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, size.w, size.h);

    // 격자 (5cm)
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -0.7; x <= 0.7001; x += 0.05) {
      const a = S({ x, y: WORLD.minY });
      const b = S({ x, y: WORLD.maxY });
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    for (let y = 0; y <= 0.7001; y += 0.05) {
      const a = S({ x: WORLD.minX, y });
      const b = S({ x: WORLD.maxX, y });
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    // 작업 공간 (최대 도달 거리)
    const o = S(ARM.base);
    const R = maxReach(ARM) * view.scale;
    ctx.fillStyle = c.reach;
    ctx.globalAlpha = 0.08;
    ctx.beginPath();
    ctx.arc(o.x, o.y, R, Math.PI, 2 * Math.PI);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = c.reach;
    ctx.beginPath();
    ctx.arc(o.x, o.y, R, Math.PI, 2 * Math.PI);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = c.text;
    ctx.font = "12px system-ui, sans-serif";
    ctx.fillText(`최대 도달 ${Math.round(maxReach(ARM) * 1000)}mm`, o.x + R * 0.72, o.y - R * 0.72);

    // 바닥
    const f1 = S({ x: WORLD.minX, y: 0 });
    const f2 = S({ x: WORLD.maxX, y: 0 });
    ctx.strokeStyle = c.text;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(f1.x, f1.y);
    ctx.lineTo(f2.x, f2.y);
    ctx.stroke();

    // 수직 잡기 가능 범위 (그리퍼 방향을 -90° 로 고정했을 때 끝점이 갈 수 있는 고리 영역)
    if (mode === "down") {
      const wc = S(WS_DOWN.center);
      ctx.save();
      // 바닥 위쪽만 표시
      ctx.beginPath();
      ctx.rect(0, 0, size.w, f1.y);
      ctx.clip();
      ctx.beginPath();
      ctx.arc(wc.x, wc.y, WS_DOWN.rMax * view.scale, 0, 2 * Math.PI);
      ctx.arc(wc.x, wc.y, WS_DOWN.rMin * view.scale, 0, 2 * Math.PI, true);
      ctx.fillStyle = c.ok;
      ctx.globalAlpha = 0.1;
      ctx.fill("evenodd");
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c.ok;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      ctx.fillStyle = c.ok;
      ctx.fillText("수직 잡기 가능 범위", wc.x - WS_DOWN.rMax * view.scale + 8, f1.y - 8);
    }

    // 끝점 자취
    const trail = trailRef.current;
    if (trail.length > 1) {
      ctx.strokeStyle = c.trail;
      ctx.lineWidth = 2;
      ctx.beginPath();
      trail.forEach((p, i) => {
        const s = S(p);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.stroke();
    }

    // 티칭 경로 미리보기: PTP 는 점선 곡선(끝점이 휘어 감), LIN 은 실선 직선, 갈 수 없는 구간은 빨간 점선
    ctx.lineWidth = 2;
    for (const seg of preview) {
      ctx.strokeStyle = seg.ok ? c.reach : c.danger;
      ctx.globalAlpha = seg.ok ? 0.55 : 0.9;
      ctx.setLineDash(seg.ok && seg.motion === "LIN" ? [] : [5, 5]);
      ctx.beginPath();
      seg.points.forEach((p, i) => {
        const sp = S(p);
        if (i === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // 티칭 포인트 번호: 재생 중 향하는 곳은 채움, 막힌 곳은 빨강
    ctx.font = "bold 11px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    pointPositions.forEach((p, i) => {
      const sp = S(p);
      const isActive = activePoint === i;
      const isError = errorPoint === i;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 10, 0, 2 * Math.PI);
      ctx.fillStyle = isError ? c.danger : isActive ? c.reach : c.bg;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isError ? c.danger : c.reach;
      ctx.stroke();
      ctx.fillStyle = isError || isActive ? c.bg : c.reach;
      ctx.fillText(String(i + 1), sp.x, sp.y + 0.5);
    });
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";

    // 목표 (닿지 않을 때 빨간 점선)
    if (target && status.kind !== "ok") {
      const t = S(target);
      const end = S(pose);
      ctx.strokeStyle = c.danger;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(t.x, t.y, 7, 0, 2 * Math.PI);
      ctx.stroke();
    }

    // 받침대
    ctx.fillStyle = c.joint;
    ctx.fillRect(o.x - 26, o.y - 4, 52, 12);

    // 링크 + 관절
    const pts = jointPositions(ARM, q).map(S);
    const widths = [16, 12, 8];
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = nearLimit[i] ? c.warn : c.link[i];
      ctx.lineWidth = widths[i];
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(pts[i].x, pts[i].y);
      ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
      ctx.stroke();
    }
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = c.bg;
      ctx.strokeStyle = c.joint;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, [11, 9, 7][i], 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }

    // 그리퍼 (끝점 방향 phi 기준 두 손가락) — 열림이면 벌리고 닫힘이면 오므림
    const end = pts[3];
    const phi = pose.phi;
    const ux = Math.cos(phi), uy = -Math.sin(phi); // 화면 좌표의 진행 방향
    const nx = -uy, ny = ux;
    ctx.strokeStyle = c.joint;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (const side of [1, -1]) {
      const spread = gripper === "open" ? 10 : 4;
      const bx = end.x + nx * spread * side, by = end.y + ny * spread * side;
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx + ux * 14, by + uy * 14);
    }
    ctx.stroke();

    // 드래그 손잡이
    ctx.strokeStyle = c.reach;
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(end.x, end.y, GRAB_RADIUS_PX - 6, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.setLineDash([]);
  }, [q, size, target, status.kind, pose, nearLimit, mode, preview, pointPositions, activePoint, errorPoint, gripper]);

  // ── 자세 전환 애니메이션 (반대편으로 넘어갈 때만, 0.1~0.5초) ──
  // moveTo 가 전환 끝에 자기 자신을 다시 부르므로, 함수 참조는 ref 로 넘긴다
  const moveToWorldRef = useRef<(w: { x: number; y: number }) => void>(() => {});

  const startTransition = useCallback((goal: Joints) => {
    const from = qRef.current;
    const path = transitionPath(ARM, from, goal, PHI_DOWN);
    transitionRef.current = { from, path, start: performance.now(), duration: transitionDuration(from, path) };
    setTransitioning(true);
    const frame = (now: number) => {
      const tr = transitionRef.current;
      if (!tr) return;
      const s = Math.min(1, (now - tr.start) / 1000 / tr.duration);
      const qn = sampleTransition(tr.from, tr.path, s);
      qRef.current = qn;
      setQ(qn);
      if (s < 1) {
        rafRef.current = requestAnimationFrame(frame);
        return;
      }
      // 전환 끝: 그동안 마우스가 움직였으면 그 위치로 이어서 따라간다
      transitionRef.current = null;
      rafRef.current = null;
      setTransitioning(false);
      const pending = pendingTargetRef.current;
      pendingTargetRef.current = null;
      if (pending) moveToWorldRef.current(pending);
    };
    rafRef.current = requestAnimationFrame(frame);
  }, []);

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  const moveToWorld = useCallback(
    (w: { x: number; y: number }) => {
      setTarget(w);
      // 전환 중에는 목표만 기억했다가 전환이 끝나면 이어서 따라간다
      if (transitionRef.current) {
        pendingTargetRef.current = w;
        return;
      }
      const cur = qRef.current;

      if (modeRef.current === "free") {
        const r = inverseKinematicsPosition(ARM, w, cur);
        setStatus(r.ok ? { kind: "ok" } : { kind: r.reason });
        setTilt(0);
        if (r.ok) {
          qRef.current = r.q;
          setQ(r.q);
        }
        return;
      }

      // 수직 잡기 / 각도 유지: 평소엔 즉시 따라가고, 막다른 길(반대편으로 넘어갈 때 등)에서만 자세 전환
      const phi = modeRef.current === "down" ? PHI_DOWN : lockPhiRef.current;
      const plan = planDrag(ARM, w, phi, cur);
      if (plan.kind === "fail") {
        setStatus({ kind: plan.reason });
        return;
      }
      setStatus({ kind: "ok" });
      setTilt(plan.tilt);
      if (plan.kind === "track") {
        qRef.current = plan.q;
        setQ(plan.q);
      } else {
        startTransition(plan.q);
      }
    },
    [startTransition],
  );

  useEffect(() => {
    moveToWorldRef.current = moveToWorld;
  }, [moveToWorld]);

  // ── 마우스/터치로 끝점 끌기 (역기구학) ──
  const moveTo = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      const view = viewRef.current;
      if (!canvas || !view) return;
      const rect = canvas.getBoundingClientRect();
      moveToWorld(screenToWorld(view, { x: clientX - rect.left, y: clientY - rect.top }));
    },
    [moveToWorld],
  );

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (busy) return;
    draggingRef.current = true;
    lockPhiRef.current = forwardKinematics(ARM, qRef.current).phi; // '각도 유지' 기준
    e.currentTarget.setPointerCapture(e.pointerId);
    moveTo(e.clientX, e.clientY);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingRef.current) moveTo(e.clientX, e.clientY);
  };
  const onPointerUp = () => {
    draggingRef.current = false;
  };

  // ── 3D 화면에서 팔 끝 끌기: 마우스 광선이 팔 평면(z = 0)과 만나는 점을 2D 끌기와 같은 계산에 ──
  const onPointer3d = (kind: PointerKind, ray: PointerRay) => {
    if (kind === "up") {
      draggingRef.current = false;
      return;
    }
    if (kind === "down") {
      if (busy) return false;
      draggingRef.current = true;
      lockPhiRef.current = forwardKinematics(ARM, qRef.current).phi; // '각도 유지' 기준
    }
    if (!draggingRef.current) return;
    const hit = rayToPlaneZ0(ray.origin, ray.dir);
    if (hit) moveToWorld(hit); // 평면과 거의 평행하게 볼 때는 무시
  };

  const cancelTransition = () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    transitionRef.current = null;
    pendingTargetRef.current = null;
    setTransitioning(false);
  };

  const setJoint = (i: number, valueDeg: number) => {
    cancelTransition();
    setTilt(0);
    setQ((cur) => {
      const next = [...cur] as Joints;
      next[i] = deg(valueDeg);
      return next;
    });
    setStatus({ kind: "ok" });
    setTarget(null);
  };

  const flipElbow = () => {
    cancelTransition();
    const r = inverseKinematics(ARM, pose, q[1] <= 0 ? "down" : "up");
    if (r.ok) {
      setQ(r.q);
      setStatus({ kind: "ok" });
    } else {
      setStatus({ kind: r.reason });
    }
  };

  const changeMode = (next: GripMode) => {
    setMode(next);
    modeRef.current = next;
    if (next !== "down") return;
    // 수직 모드로 바꾸면 지금 위치에서 그리퍼를 바로 세운다
    const r = inverseKinematicsFixedOrientation(ARM, pose, PHI_DOWN, q);
    if (r.ok) {
      qRef.current = r.q;
      setQ(r.q);
      setStatus({ kind: "ok" });
    } else {
      setStatus({ kind: r.reason });
    }
  };

  const reset = () => {
    cancelTransition();
    setTilt(0);
    setQ(HOME);
    setStatus({ kind: "ok" });
    setTarget(null);
    trailRef.current = [];
  };

  /** 재생 시작 전: 드래그 중이던 자세 전환·경고를 정리 */
  const beforePlay = () => {
    cancelTransition();
    draggingRef.current = false;
    setTarget(null);
    setStatus({ kind: "ok" });
    setTilt(0);
  };

  const singular = m < SINGULARITY_THRESHOLD;
  const chips = armChips({
    q,
    mode,
    play: { status: pb.status, active: pb.active },
    problem: status.kind === "ok" ? null : status.kind,
    singular,
    nearLimit: nearLimit.some(Boolean),
  });

  // 3D 장면이 매 프레임 읽는 상태 (2D 그림과 같은 값)
  const armView: ArmView = {
    q,
    gripper,
    points: pointPositions,
    active: activePoint,
    error: errorPoint,
    preview,
    trail: [], // 자취는 3D 가 매 프레임 trailRef 에서 읽음
    mode,
    target: target && status.kind !== "ok" ? target : null,
  };
  const armViewRef = useRef(armView); // 처음 값이 있어서 3D 첫 프레임부터 그릴 수 있음
  useEffect(() => {
    armViewRef.current = armView;
  });

  const jogTab = (
    <div className={sim.stack}>
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>그리퍼 방향 (드래그할 때)</h2>
          <div className={styles.segmented} role="radiogroup" aria-label="그리퍼 방향 모드">
            {GRIP_MODES.map((gm) => (
              <button
                key={gm.id}
                role="radio"
                aria-checked={mode === gm.id}
                className={mode === gm.id ? styles.segActive : styles.seg}
                onClick={() => changeMode(gm.id)}
                disabled={busy}
              >
                {gm.label}
              </button>
            ))}
          </div>
          <p className={styles.modeDesc}>{GRIP_MODES.find((gm) => gm.id === mode)?.desc}</p>
        </div>

        <div className={styles.card}>
          <h2 className={styles.cardTitle}>관절 조그 (순기구학)</h2>
          {q.map((qi, i) => (
            <label key={i} className={styles.slider}>
              <span className={styles.sliderHead}>
                <span>{JOINT_NAMES[i]}</span>
                <span className={nearLimit[i] ? styles.warnText : styles.value}>
                  {toDeg(qi).toFixed(1)}°
                </span>
              </span>
              <input
                type="range"
                min={toDeg(ARM.limits[i][0])}
                max={toDeg(ARM.limits[i][1])}
                step={0.5}
                value={toDeg(qi)}
                onChange={(e) => setJoint(i, Number(e.target.value))}
                disabled={busy}
              />
              <span className={styles.range}>
                {toDeg(ARM.limits[i][0]).toFixed(0)}° ~ {toDeg(ARM.limits[i][1]).toFixed(0)}°
              </span>
            </label>
          ))}
          <div className={styles.buttons}>
            <button onClick={flipElbow} disabled={busy}>
              팔꿈치 반전
            </button>
            <button onClick={reset} disabled={busy}>
              홈 자세
            </button>
          </div>
        </div>

        <div className={styles.card}>
          <h2 className={styles.cardTitle}>끝점 자세</h2>
          <dl className={styles.stats}>
            <dt>X</dt>
            <dd>{(pose.x * 1000).toFixed(1)} mm</dd>
            <dt>Y</dt>
            <dd>{(pose.y * 1000).toFixed(1)} mm</dd>
            <dt>방향 φ</dt>
            <dd>{toDeg(pose.phi).toFixed(1)}°</dd>
          </dl>
          <div className={styles.meter}>
            <span className={styles.sliderHead}>
              <span>조작성 (특이점과의 거리)</span>
              <span className={singular ? styles.warnText : styles.value}>{m.toFixed(2)}</span>
            </span>
            <div className={styles.bar}>
              <div
                className={singular ? styles.barFillWarn : styles.barFill}
                style={{ width: `${Math.round(m * 100)}%` }}
              />
            </div>
          </div>
        </div>

        <div className={styles.card} aria-live="polite">
          <h2 className={styles.cardTitle}>상태</h2>
          <ul className={styles.status}>
            {status.kind === "unreachable" && (
              <li className={styles.danger}>
                {mode === "free" ? "⛔ 닿을 수 없는 위치예요" : "⛔ 이 그리퍼 방향으로는 닿을 수 없는 위치예요"}
              </li>
            )}
            {status.kind === "joint_limit" && (
              <li className={styles.danger}>⛔ 관절 회전 범위를 넘어야 하는 위치예요</li>
            )}
            {status.kind === "floor" && <li className={styles.danger}>⛔ 팔이 바닥에 닿아서 갈 수 없는 위치예요</li>}
            {transitioning && <li className={styles.info}>🔄 반대편으로 넘어가며 자세를 바꾸는 중</li>}
            {busy && (
              <li className={styles.info}>
                {pb.status === "playing" ? "▶ 프로그램 재생 중" : "⏸ 일시정지"}
                {pb.active !== null && ` — P${pb.active + 1}`} · 손 조작은 잠겨 있어요
              </li>
            )}
            {status.kind === "ok" && mode !== "free" && tilt > TILT_NOTICE && (
              <li className={styles.warn}>
                ↘ 여기서는 {mode === "down" ? "수직으로" : "그 각도로"} 잡을 수 없어 {toDeg(tilt).toFixed(0)}° 기울였어요
              </li>
            )}
            {singular && <li className={styles.warn}>⚠️ 특이점 근처 — 팔이 거의 다 펴지거나 접혔어요</li>}
            {nearLimit.some(Boolean) && (
              <li className={styles.warn}>
                ⚠️ 관절 한계 근처: {nearLimit.flatMap((v, i) => (v ? [JOINT_NAMES[i]] : [])).join(", ")}
              </li>
            )}
            {status.kind === "ok" &&
              !singular &&
              !nearLimit.some(Boolean) &&
              !transitioning &&
              (mode === "free" || tilt <= TILT_NOTICE) && (
              <li className={styles.ok}>✅ 정상</li>
            )}
          </ul>
        </div>
    </div>
  );

  const teachTab = (
    <div className={sim.stack}>
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>티칭 펜던트</h2>
          <TeachPendant
            points={program.points}
            onChange={(next) => {
              pb.clearError();
              program.commit(next);
            }}
            onSaveCurrent={saveCurrentPoint}
            notice={program.notice}
            playback={{
              status: pb.status,
              active: pb.active,
              error: pb.error,
              loop,
              onPlay: () => {
                if (pb.status === "idle") beforePlay();
                pb.play();
              },
              onPause: pb.pause,
              onStep: () => {
                if (pb.status === "idle") beforePlay();
                pb.step();
              },
              onStop: pb.stop,
              onToggleLoop: () => {
                pb.clearError();
                setLoop((v) => !v);
              },
            }}
          />
        </div>

    </div>
  );

  const view2d = (
    <div ref={setWrapEl} className={sim.fill}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        style={{ width: size.w, height: size.h, border: 0, borderRadius: 0 }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        aria-label="로봇팔 작업 공간. 드래그하면 끝점이 따라옵니다."
      />
    </div>
  );

  return (
    <section aria-label="로봇팔 시뮬레이터">
      <SimulatorShell
        chips={chips.chips.map((c) => ({
          id: c.id,
          tone: c.tone,
          label: (
            <>
              {c.name} <b>{c.value}</b>
            </>
          ),
        }))}
        chipsSummary={chips.summary}
        can3d={can3d}
        view2d={view2d}
        view3d={
          <Scene3D
            load={loadArmScene}
            state={() => ({ ...armViewRef.current, trail: trailRef.current })}
            view={VIEW_3D}
            onFail={() => setCan3d(false)}
            fallback={view2d}
            ariaLabel="로봇팔 3D 장면. 팔 끝을 끌어 움직이고, 빈 곳을 끌어 화면을 돌릴 수 있어요."
            onPointer={onPointer3d}
          />
        }
        hints={HINTS}
        tabs={[
          { id: "jog", label: "조그", content: jogTab },
          { id: "teach", label: "티칭 펜던트", content: teachTab },
          {
            id: "speed",
            label: "속도 그래프",
            content: (
              <div className={styles.card}>
                <h2 className={styles.cardTitle}>관절 속도 (재생 중)</h2>
                <SpeedChart log={speedLog} limits={DEFAULT_LIMITS.joints.vMax} names={JOINT_NAMES} />
              </div>
            ),
          },
        ]}
      />
    </section>
  );
}
