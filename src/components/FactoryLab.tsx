"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_ARM as ARM, forwardKinematics, jointPositions } from "@/lib/robotics/kinematics";
import { type View, fitView, worldToScreen } from "@/lib/robotics/view";
import { type FactoryState, POSES, createFactory, setCameraNoise } from "@/lib/factory/factory";
import { type PlcRun, followFrame, startFollow } from "@/lib/plc/plcRun";
import { DEFAULT_CAMERA } from "@/lib/factory/vision";
import { DEFAULT_LINE as LINE, type Part } from "@/lib/factory/line";
import { CameraCard, FactoryVisionThumb, RobotCard, StatsCard } from "./FactoryCards";
import PlcPanel from "./plc/PlcPanel";
import SimulatorShell from "./sim/SimulatorShell";
import sim from "./sim/SimPanel.module.css";
import Scene3D from "./three/Scene3D";
import { factoryChips } from "@/lib/factory/simStatus";
import styles from "./FactoryLab.module.css";

const SEED = 2026; // 고정 시드 → 새로고침해도 같은 부품 순서 (재현 가능)
const SPEEDS = [1, 2, 4] as const;
const WORLD = { minX: -0.56, maxX: 0.8, minY: -0.05, maxY: 0.62 };
const BELT = { left: 0.27, right: 0.78, thick: 0.018 };
const BIN = { w: 0.12, h: 0.08 };
const BINS = [
  { key: "ok" as const, x: POSES.aboveOk.x, label: "정상" },
  { key: "ng" as const, x: POSES.aboveNg.x, label: "불량" },
];
const CAMERA_Y = 0.2;
const FLASH_TIME = 0.25; // 촬영 순간 시야가 밝아지는 시간 (시뮬레이션 초)

const loadFactoryScene = () => import("./three/scenes/factoryScene");
const VIEW_3D = { target: [0.12, 0.12, 0] as [number, number, number], camera: [0.29, 1.07, 1.88] as [number, number, number] };
const HINTS = ["왼쪽 드래그: 회전", "오른쪽 드래그: 이동", "휠: 확대"];

function cssVar(el: Element, name: string) {
  return getComputedStyle(el).getPropertyValue(name).trim();
}

/** 부품 하나 (정사각형, 깨진 모서리는 삼각형만큼 잘라냄 — 카메라 이미지와 같은 모서리 번호) */
function drawPart(ctx: CanvasRenderingContext2D, view: View, part: Part, cx: number, cy: number) {
  const s = LINE.partSize * view.scale;
  const c = worldToScreen(view, { x: cx, y: cy });
  const L = c.x - s / 2, T = c.y - s / 2, R = L + s, B = T + s;
  // 모서리 0=왼쪽 위, 1=오른쪽 위, 2=오른쪽 아래, 3=왼쪽 아래
  const corners = [[L, T], [R, T], [R, B], [L, B]];
  const k = part.chip ? part.chip.size * s : 0;
  ctx.beginPath();
  corners.forEach(([x, y], i) => {
    if (part.chip?.corner !== i) {
      ctx.lineTo(x, y);
      return;
    }
    const prev = corners[(i + 3) % 4];
    const next = corners[(i + 1) % 4];
    const toward = (p: number[], d: number) => [x + Math.sign(p[0] - x) * d, y + Math.sign(p[1] - y) * d];
    const a = toward(prev, k);
    const b = toward(next, k);
    ctx.lineTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
  });
  ctx.closePath();
  ctx.fillStyle = `hsl(${part.hue} 65% 50%)`;
  ctx.fill();
}

export default function FactoryLab() {
  const [wrapEl, setWrapEl] = useState<HTMLDivElement | null>(null); // 2D 보기 칸 (3D/2D 전환으로 다시 생길 수 있음)
  const [can3d, setCan3d] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // 공장과 PLC(섀도)를 한 상태로: 한 프레임의 여러 걸음마다 PLC 도 스캔해야 한 걸음짜리 신호를 놓치지 않음
  const [world, setWorld] = useState<{ fs: FactoryState; plc: PlcRun }>(() => ({ fs: createFactory(SEED), plc: startFollow() }));
  const fs = world.fs;
  const setPlc = useCallback((f: (r: PlcRun) => PlcRun) => setWorld((s) => ({ ...s, plc: f(s.plc) })), []);
  const [running, setRunning] = useState(false);
  const [plcForce, setPlcForce] = useState(false); // PLC 직접 해 보기 중에는 공장 운전을 막음
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [noise, setNoise] = useState(DEFAULT_CAMERA.noise);
  const changeNoise = (n: number) => {
    setNoise(n);
    setWorld((s) => ({ ...s, fs: setCameraNoise(s.fs, n) })); // 다음 촬영부터 적용
  };
  const [size, setSize] = useState({ w: 900, h: 450 });
  const status = useMemo(() => factoryChips(fs, running), [fs, running]);
  const fsRef = useRef(fs); // 3D 장면이 매 프레임 읽음
  useEffect(() => {
    fsRef.current = fs;
  }, [fs]);

  // 벨트 무늬가 실제 이동 거리만큼 흐르게: 이전 프레임과 같은 부품의 x 차이로 계산
  const beltRef = useRef({ offset: 0, prev: new Map<number, number>() });
  const shotRef = useRef({ id: -1, at: -Infinity });

  // ── 캔버스 크기: 장면 칸을 꽉 채움 ──
  useEffect(() => {
    if (!wrapEl) return;
    const ro = new ResizeObserver(([entry]) => {
      setSize({ w: Math.round(entry.contentRect.width), h: Math.round(entry.contentRect.height) });
    });
    ro.observe(wrapEl);
    return () => ro.disconnect();
  }, [wrapEl]);

  // ── 시간 흐르기: 계산은 followFrame(= runFactory 와 같은 결과 + 걸음마다 PLC 스캔, 테스트됨), 여기는 화면 시간을 넘겨주기만 ──
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last: number | null = null;
    const frame = (now: number) => {
      const dt = last === null ? 0 : (now - last) / 1000;
      last = now;
      if (dt > 0)
        setWorld((s) => {
          const r = followFrame(s.plc, s.fs, dt, speed);
          return { fs: r.fs, plc: r.run };
        });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [running, speed]);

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
    const view = fitView(size.w, size.h, WORLD, 16);
    const S = (x: number, y: number) => worldToScreen(view, { x, y });
    const px = (m: number) => m * view.scale;
    const c = {
      bg: cssVar(canvas, "--canvas-bg"),
      grid: cssVar(canvas, "--canvas-grid"),
      text: cssVar(canvas, "--muted"),
      joint: cssVar(canvas, "--joint"),
      link: [cssVar(canvas, "--link-1"), cssVar(canvas, "--link-2"), cssVar(canvas, "--link-3")],
      belt: cssVar(canvas, "--belt"),
      beltMark: cssVar(canvas, "--belt-mark"),
      roller: cssVar(canvas, "--roller"),
      bin: cssVar(canvas, "--bin"),
      sensorOn: cssVar(canvas, "--sensor-on"),
      camera: cssVar(canvas, "--camera"),
      cone: cssVar(canvas, "--camera-cone"),
      flash: cssVar(canvas, "--camera-flash"),
    };

    // 벨트 이동 거리 누적
    const belt = beltRef.current;
    const lead = fs.line.parts.find((p) => belt.prev.has(p.id));
    if (lead) belt.offset += belt.prev.get(lead.id)! - lead.x;
    belt.prev = new Map(fs.line.parts.map((p) => [p.id, p.x]));
    if (fs.lastShot && fs.lastShot.partId !== shotRef.current.id) shotRef.current = { id: fs.lastShot.partId, at: fs.time };

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, size.w, size.h);
    ctx.font = "12px system-ui, sans-serif";
    ctx.textAlign = "center";

    // 바닥
    const f0 = S(WORLD.minX, 0), f1 = S(WORLD.maxX, 0);
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(f0.x, f0.y);
    ctx.lineTo(f1.x, f1.y);
    ctx.stroke();

    // 상자 (정상 / 불량) + 담긴 부품 (최근 10개까지 작게 쌓아 보여줌)
    for (const b of BINS) {
      const tl = S(b.x - BIN.w / 2, BIN.h), br = S(b.x + BIN.w / 2, 0);
      ctx.strokeStyle = c.bin;
      ctx.lineWidth = 3;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(tl.x, tl.y);
      ctx.lineTo(tl.x, br.y);
      ctx.lineTo(br.x, br.y);
      ctx.lineTo(br.x, tl.y);
      ctx.stroke();
      const items = fs.bins[b.key];
      const mini = 0.018, perRow = 5;
      items.slice(-10).forEach((it, i) => {
        const col = i % perRow, row = Math.floor(i / perRow);
        const x = b.x - BIN.w / 2 + 0.012 + col * (mini + 0.003);
        const p = S(x, 0.004 + (row + 1) * (mini + 0.003));
        ctx.fillStyle = `hsl(${it.part.hue} 65% 50%)`;
        ctx.fillRect(p.x, p.y, px(mini), px(mini));
      });
      ctx.fillStyle = c.text;
      ctx.fillText(`${b.label} ${items.length}`, (tl.x + br.x) / 2, br.y + 16);
    }

    // 컨베이어 벨트 + 흐르는 무늬 + 양끝 롤러
    const bt = S(BELT.left, LINE.beltY), bb = S(BELT.right, LINE.beltY - BELT.thick);
    ctx.fillStyle = c.belt;
    ctx.beginPath();
    ctx.roundRect(bt.x, bt.y, bb.x - bt.x, bb.y - bt.y, (bb.y - bt.y) / 2);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = c.beltMark;
    ctx.lineWidth = 2;
    const pitch = 0.03;
    const shift = (((belt.offset % pitch) + pitch) % pitch);
    for (let x = BELT.right + shift; x > BELT.left - pitch; x -= pitch) {
      const a = S(x, LINE.beltY), z = S(x - 0.008, LINE.beltY - BELT.thick);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(z.x, z.y);
      ctx.stroke();
    }
    ctx.restore();
    for (const x of [BELT.left, BELT.right]) {
      const p = S(x, LINE.beltY - BELT.thick / 2);
      ctx.fillStyle = c.roller;
      ctx.beginPath();
      ctx.arc(p.x, p.y, px(BELT.thick) * 0.42, 0, 2 * Math.PI);
      ctx.fill();
    }
    // 다리
    ctx.strokeStyle = c.belt;
    ctx.lineWidth = 3;
    for (const x of [BELT.left + 0.03, BELT.right - 0.03]) {
      const a = S(x, LINE.beltY - BELT.thick), z = S(x, 0);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(z.x, z.y);
      ctx.stroke();
    }

    // 광센서 (벨트 아래 ▲, 부품이 멈춰 있으면 켜짐)
    const atSensor = fs.line.parts[0]?.x === LINE.sensorX;
    const sp = S(LINE.sensorX, LINE.beltY - BELT.thick - 0.004);
    ctx.fillStyle = atSensor ? c.sensorOn : c.bin;
    ctx.beginPath();
    ctx.moveTo(sp.x, sp.y);
    ctx.lineTo(sp.x - 6, sp.y + 10);
    ctx.lineTo(sp.x + 6, sp.y + 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = c.text;
    ctx.fillText("센서", sp.x, sp.y + 24);

    // 가상 카메라 (시야 원뿔, 촬영 순간 밝게)
    const cam = S(LINE.cameraX, CAMERA_Y);
    const coneL = S(LINE.cameraX - LINE.partSize, LINE.beltY), coneR = S(LINE.cameraX + LINE.partSize, LINE.beltY);
    ctx.fillStyle = fs.time - shotRef.current.at < FLASH_TIME ? c.flash : c.cone;
    ctx.beginPath();
    ctx.moveTo(cam.x, cam.y);
    ctx.lineTo(coneL.x, coneL.y);
    ctx.lineTo(coneR.x, coneR.y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = c.camera;
    ctx.beginPath();
    ctx.roundRect(cam.x - 14, cam.y - 20, 28, 16, 3);
    ctx.fill();
    ctx.fillRect(cam.x - 5, cam.y - 5, 10, 5);
    const mount = S(LINE.cameraX, CAMERA_Y + 0.04);
    ctx.fillRect(cam.x - 1.5, mount.y, 3, cam.y - 20 - mount.y);
    ctx.fillStyle = c.text;
    ctx.fillText("카메라", cam.x + 40, cam.y - 8);

    // 벨트 위 부품
    for (const p of fs.line.parts) drawPart(ctx, view, p, p.x, LINE.beltY + LINE.partSize / 2);

    // 투입구 표시
    const inlet = S(LINE.spawnX, LINE.beltY + LINE.partSize + 0.03);
    ctx.fillStyle = c.text;
    ctx.fillText("← 투입", inlet.x, inlet.y);

    // 로봇팔: 받침대 + 링크 + 관절 + 그리퍼
    const q = fs.cell.q;
    const o = S(0, 0);
    ctx.fillStyle = c.joint;
    ctx.fillRect(o.x - 26, o.y - 4, 52, 12);
    const pts = jointPositions(ARM, q).map((p) => S(p.x, p.y));
    const widths = [16, 12, 8];
    ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = c.link[i];
      ctx.lineWidth = widths[i];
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
    // 들고 있는 부품 (그리퍼 끝 = 부품 중심)
    const pose = forwardKinematics(ARM, q);
    if (fs.cell.held) drawPart(ctx, view, fs.cell.held.part, pose.x, pose.y);
    // 그리퍼: 닫히면 부품 폭에 맞게 오므림
    const end = pts[3];
    const ux = Math.cos(pose.phi), uy = -Math.sin(pose.phi);
    const nx = -uy, ny = ux;
    const half = px(LINE.partSize) / 2;
    const spread = fs.cell.gripper === "open" ? half + 8 : half + 2;
    ctx.strokeStyle = c.joint;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (const side of [1, -1]) {
      const bx = end.x - ux * half * 0.6 + nx * spread * side, by = end.y - uy * half * 0.6 + ny * spread * side;
      ctx.moveTo(end.x - ux * half * 0.6, end.y - uy * half * 0.6);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx + ux * half * 1.6, by + uy * half * 1.6);
    }
    ctx.stroke();
  }, [fs, size]);

  const reset = () => {
    setRunning(false);
    beltRef.current = { offset: 0, prev: new Map() };
    shotRef.current = { id: -1, at: -Infinity };
    setWorld((s) => ({ fs: createFactory(SEED, { ...DEFAULT_CAMERA, noise }), plc: plcForce ? s.plc : startFollow() })); // 잡음 설정은 유지, PLC 도 처음부터
  };

  const view2d = (
    <div ref={setWrapEl} className={sim.fill}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        style={{ width: size.w, height: size.h }}
        role="img"
        aria-label={`공장 라인: 벨트 위 부품 ${fs.line.parts.length}개, 정상 상자 ${fs.bins.ok.length}개, 불량 상자 ${fs.bins.ng.length}개`}
      />
    </div>
  );

  const runTab = (
    <div className={sim.stack}>
      <section className={sim.sec} aria-label="조작반">
        <h3>조작반</h3>
        <div className={styles.controls}>
          <button className={styles.primary} onClick={() => setRunning((r) => !r)} disabled={plcForce} title={plcForce ? "PLC 탭에서 직접 해 보기 중이에요" : undefined}>
            {running ? "⏸ 일시정지" : fs.time > 0 ? "▶ 이어서" : "▶ 시작"}
          </button>
          <div className={styles.speed} role="group" aria-label="배속">
            {SPEEDS.map((s) => (
              <button key={s} className={s === speed ? styles.on : undefined} aria-pressed={s === speed} onClick={() => setSpeed(s)}>
                {s}×
              </button>
            ))}
          </div>
          <label className={styles.noise}>
            <span>
              카메라 잡음 <b>{noise}</b>
            </span>
            <input
              type="range"
              min={0}
              max={40}
              step={5}
              value={noise}
              onChange={(e) => changeNoise(Number(e.target.value))}
              aria-describedby="noise-help"
            />
          </label>
          <button onClick={reset} disabled={fs.time === 0}>
            ↺ 처음부터
          </button>
          <span className={styles.clock}>라인 가동 {fs.time.toFixed(1)}초</span>
        </div>
        <p id="noise-help" className={styles.hint}>
          {fs.time === 0 && "▶ 시작을 누르면 오른쪽 투입구에서 부품이 들어오기 시작해요. "}
          카메라 잡음은 다음 촬영부터 적용돼요. 25까지는 거의 항상 맞히고, 30부터는 정상품을 깨짐으로 잘못 거부하는 일이 늘어요.
        </p>
      </section>
      <RobotCard fs={fs} />
    </div>
  );

  return (
    <div className={styles.lab}>
      <SimulatorShell
        chips={status.chips.map((c) => ({
          id: c.id,
          tone: c.tone,
          label: (
            <>
              {c.name} <b>{c.value}</b>
            </>
          ),
        }))}
        chipsSummary={status.summary}
        can3d={can3d}
        view2d={view2d}
        view3d={
          <Scene3D
            load={loadFactoryScene}
            state={() => fsRef.current}
            view={VIEW_3D}
            onFail={() => setCan3d(false)}
            fallback={view2d}
            ariaLabel="공장 라인 3D 장면. 마우스로 돌려 보고 확대할 수 있어요."
          />
        }
        inset={<FactoryVisionThumb fs={fs} className={sim.inset} okClass={sim.ok} ngClass={sim.ng} />}
        hints={HINTS}
        tabs={[
          { id: "run", label: "운전·로봇", content: runTab },
          {
            id: "cam",
            label: "카메라·집계",
            content: (
              <div className={sim.stack}>
                <CameraCard fs={fs} />
                <StatsCard fs={fs} />
              </div>
            ),
          },
          { id: "plc", label: "PLC", content: <PlcPanel fs={fs} run={world.plc} setRun={setPlc} running={running} setRunning={setRunning} force={plcForce} setForce={setPlcForce} /> },
        ]}
      />
    </div>
  );
}
