"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { type View, fitView, worldToScreen } from "@/lib/robotics/view";
import { ATTEMPTS } from "@/lib/crane/game";
import { type Defect, type DollKind, PRIZES } from "@/lib/crane/prizes";
import { BOX_W, BIN_X, CAMERA, CONVEYOR_SPEED, CRANE_OFFSET, FILL_X, UNLOAD } from "@/lib/line/layout";
import { BINS } from "@/lib/line/inspector";
import { type PlantState, createPlant, runPlant, shippedScore } from "@/lib/line/plant";
import { summarizeLine } from "@/lib/line/stats";
import { NoticeBar } from "./CraneCards";
import styles from "./CraneLab.module.css";
import { LineCameraCard, LineStatsCard, LotCard, ResultCard, VisionThumb } from "./LineCards";
import SimulatorShell from "./sim/SimulatorShell";
import sim from "./sim/SimPanel.module.css";
import Scene3D from "./three/Scene3D";
import { INSPECT_STEPS, lineChips, resultCells } from "@/lib/line/simStatus";
import { RankingCard } from "./LineRanking";
import { drawArm, drawCabinet, drawClaw, drawDoll, drawPitMap } from "./draw/scene";
import CraneMoveButtons from "./CraneMoveButtons";
import { type Dir, type HeldKeys, NO_KEYS, keysToInput, pitMapRange } from "@/lib/crane/input";

const WORLD = { minX: -0.56, maxX: 1.44, minY: -0.05, maxY: 0.62 };
const BIN = { w: 0.1, h: 0.08 };
const BOX_H = 0.08;

type Speed = 1 | 2 | 4;

const loadLineScene = () => import("./three/scenes/lineScene");
const VIEW_3D = { target: [0.42, 0.12, 0] as [number, number, number], camera: [0.95, 0.85, 1.55] as [number, number, number] };
const HINTS = ["왼쪽 드래그: 회전", "오른쪽 드래그: 이동", "휠: 확대", "← → ↑ ↓ 이동 · 스페이스 집기"];

function cssVar(el: Element, name: string) {
  return getComputedStyle(el).getPropertyValue(name).trim();
}

export default function LineLab() {
  const [wrapEl, setWrapEl] = useState<HTMLDivElement | null>(null); // 2D 보기 칸 (3D/2D 전환으로 다시 생길 수 있음)
  const [can3d, setCan3d] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [plant, setPlant] = useState<PlantState>(() => createPlant(2026)); // 첫 판은 고정 시드(서버·브라우저 화면 일치)
  const [size, setSize] = useState({ w: 1000, h: 340 });
  const [held, setHeld] = useState<{ dir: Dir; depth: Dir }>(NO_KEYS.button);
  const [speed, setSpeed] = useState<Speed>(1);
  const [gameKey, setGameKey] = useState(0); // 판 번호 (기록·랭킹 저장을 판마다 한 번만)
  const summary = useMemo(() => summarizeLine(plant), [plant]);
  const status = useMemo(() => lineChips(plant, summary), [plant, summary]);
  const plantRef = useRef(plant); // 3D 장면이 매 프레임 읽음
  useEffect(() => {
    plantRef.current = plant;
  }, [plant]);

  const keysRef = useRef<HeldKeys>({ ...NO_KEYS });
  const dropRef = useRef(false);
  const speedRef = useRef<Speed>(1);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  const restart = () => {
    setPlant(createPlant(Date.now() >>> 0));
    setGameKey((k) => k + 1);
  };

  // ── 캔버스 크기: 장면 칸을 꽉 채움 ──
  useEffect(() => {
    if (!wrapEl) return;
    const ro = new ResizeObserver(([entry]) => {
      setSize({ w: Math.round(entry.contentRect.width), h: Math.round(entry.contentRect.height) });
    });
    ro.observe(wrapEl);
    return () => ro.disconnect();
  }, [wrapEl]);

  // ── 키보드: ← → 누르는 동안 이동, 스페이스 집기 (글자 입력 칸에서는 무시) ──
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.key === "ArrowLeft") keysRef.current.left = true;
      else if (e.key === "ArrowRight") keysRef.current.right = true;
      else if (e.key === "ArrowUp") keysRef.current.up = true;
      else if (e.key === "ArrowDown") keysRef.current.down = true;
      else if (e.key === " " && !e.repeat) dropRef.current = true;
      else return;
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") keysRef.current.left = false;
      if (e.key === "ArrowRight") keysRef.current.right = false;
      if (e.key === "ArrowUp") keysRef.current.up = false;
      if (e.key === "ArrowDown") keysRef.current.down = false;
    };
    const blur = () => (keysRef.current = { ...NO_KEYS });
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  // ── 시간 흐르기: 계산은 runPlant(테스트됨) ──
  useEffect(() => {
    let raf = 0;
    let last: number | null = null;
    const frame = (now: number) => {
      const dt = last === null ? 0 : (now - last) / 1000;
      last = now;
      if (dt > 0) {
        const input = { ...keysToInput(keysRef.current), drop: dropRef.current };
        dropRef.current = false;
        setPlant((p) => runPlant(p, dt, input, speedRef.current));
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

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
    const view: View = fitView(size.w, size.h, WORLD, 12);
    const S = (x: number, y: number) => worldToScreen(view, { x, y });
    const SC = (x: number, y: number) => S(x + CRANE_OFFSET, y); // 크레인은 /crane 좌표 + 이동
    const px = (m: number) => m * view.scale;
    const c = {
      bg: cssVar(canvas, "--canvas-bg"),
      grid: cssVar(canvas, "--canvas-grid"),
      text: cssVar(canvas, "--muted"),
      joint: cssVar(canvas, "--joint"),
      link: [cssVar(canvas, "--link-1"), cssVar(canvas, "--link-2"), cssVar(canvas, "--link-3")],
      glass: cssVar(canvas, "--glass"),
      frame: cssVar(canvas, "--frame"),
      rail: cssVar(canvas, "--rail"),
      metal: cssVar(canvas, "--metal"),
      warn: cssVar(canvas, "--warn"),
      accent: cssVar(canvas, "--accent"),
      eye: cssVar(canvas, "--doll-eye"),
      doll: {
        common: cssVar(canvas, "--doll-common"),
        uncommon: cssVar(canvas, "--doll-uncommon"),
        rare: cssVar(canvas, "--doll-rare"),
      } as Record<DollKind, string>,
    };
    const doll = (kind: DollKind, defect: Defect, x: number, y: number, scale = 1, to = S) => {
      const p = to(x, y);
      drawDoll(ctx, kind, defect, p.x, p.y, px(PRIZES[kind].w * scale), c.doll[kind], c.eye);
    };
    const { game, boxes, inspector } = plant;
    const fontPx = Math.max(10, Math.min(12, size.w / 80));

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, size.w, size.h);
    ctx.font = `${fontPx}px system-ui, sans-serif`;
    ctx.textAlign = "center";

    // 바닥
    const g0 = S(WORLD.minX, 0), g1 = S(WORLD.maxX, 0);
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(g0.x, g0.y);
    ctx.lineTo(g1.x, g1.y);
    ctx.stroke();

    // 진열대 3칸 + 불량함 (✕ 표시, 경고색)
    for (const b of BINS) {
      const x = BIN_X[b];
      const tl = S(x - BIN.w / 2, BIN.h), br = S(x + BIN.w / 2, 0);
      ctx.strokeStyle = b === "reject" ? c.warn : c.frame;
      ctx.lineWidth = 3;
      ctx.lineJoin = "round";
      ctx.setLineDash(b === "reject" ? [6, 4] : []);
      ctx.beginPath();
      ctx.moveTo(tl.x, tl.y);
      ctx.lineTo(tl.x, br.y);
      ctx.lineTo(br.x, br.y);
      ctx.lineTo(br.x, tl.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const items = inspector.bins[b];
      items.slice(-6).forEach((d, i) => {
        const col = i % 3, row = Math.floor(i / 3);
        doll(d.kind, d.defect, x - 0.03 + col * 0.03, 0.017 + row * 0.03, 0.026 / PRIZES[d.kind].w);
      });
      ctx.fillStyle = b === "reject" ? c.warn : c.text;
      ctx.fillText(b === "reject" ? `✕ 불량 ${items.length}` : `${PRIZES[b].rarity} ${items.length}`, (tl.x + br.x) / 2, br.y + fontPx + 4);
    }

    // 위를 보는 카메라 (촬영 중이면 시야 표시)
    const cam = S(CAMERA.x, CAMERA.y);
    const camW = px(0.05);
    ctx.fillStyle = c.metal;
    ctx.fillRect(cam.x - camW / 2, cam.y, camW, S(0, 0).y - cam.y);
    ctx.beginPath();
    ctx.arc(cam.x, cam.y, px(0.014), Math.PI, 0);
    ctx.fill();
    if (inspector.phase === "shoot") {
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      const top = S(CAMERA.x, CAMERA.y + 0.12);
      ctx.beginPath();
      ctx.moveTo(cam.x, cam.y);
      ctx.lineTo(top.x - px(0.05), top.y);
      ctx.moveTo(cam.x, cam.y);
      ctx.lineTo(top.x + px(0.05), top.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = c.text;
    ctx.fillText("📷 카메라", cam.x, S(0, 0).y + fontPx + 4);

    // 컨베이어 (하역 칸 ~ 출구 아래)
    const beltL = S(UNLOAD.x - 0.07, 0.016), beltR = S(FILL_X + 0.07, 0);
    ctx.fillStyle = c.grid;
    ctx.fillRect(beltL.x, beltL.y, beltR.x - beltL.x, beltR.y - beltL.y);
    // 롤러 무늬: 컨베이어 속도로 흐름 (움직임 줄이기 설정이면 멈춤)
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const phase = reduce ? 0 : (plant.time * CONVEYOR_SPEED) % 0.04;
    ctx.strokeStyle = c.frame;
    ctx.lineWidth = 1;
    for (let x = UNLOAD.x - 0.07 + 0.04 - phase; x < FILL_X + 0.07; x += 0.04) {
      const a = S(x, 0.016), z = S(x + 0.01, 0);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(z.x, z.y);
      ctx.stroke();
    }
    ctx.fillStyle = c.text;
    ctx.fillText("하역", S(UNLOAD.x, 0).x, S(0, 0).y + fontPx + 4);

    // 상자 (로트 번호), 안의 인형: 맨 앞(로봇이 집을 것)이 가운데
    for (const box of boxes.boxes) {
      const offsets = [0, -0.028, 0.028];
      [...box.items].reverse().forEach((d, ri) => {
        const i = box.items.length - 1 - ri;
        doll(d.kind, d.defect, box.x + offsets[i], UNLOAD.y + PRIZES[d.kind].h / 2);
      });
      const tl = S(box.x - BOX_W / 2, 0.016 + BOX_H), br = S(box.x + BOX_W / 2, 0.016);
      ctx.strokeStyle = c.metal;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(tl.x, tl.y);
      ctx.lineTo(tl.x, br.y);
      ctx.lineTo(br.x, br.y);
      ctx.lineTo(br.x, tl.y);
      ctx.stroke();
      ctx.fillStyle = box.closed ? c.text : c.accent;
      ctx.fillText(`L-${box.lot}`, (tl.x + br.x) / 2, tl.y - 4);
    }

    // 인형뽑기 기계 (오른쪽)
    drawCabinet(ctx, SC, c);
    // 옆모습: 안쪽(-z) 인형부터 그려서 앞쪽 인형이 위에 보이게
    for (const it of [...game.crane.pit].sort((a, b) => a.z - b.z)) doll(game.kinds[it.id], game.defects[it.id], it.x, it.h / 2, 1, SC);
    const ch = game.crane.held;
    drawClaw(ctx, SC, px, game.crane, c, (x, y) => doll(game.kinds[ch!.id], game.defects[ch!.id], x, y, 1, SC));

    // 검사 로봇팔
    const h = inspector.held;
    drawArm(ctx, S, px, inspector.q, inspector.gripper, h ? PRIZES[h.kind].w : null, c, (x, y) => doll(h!.kind, h!.defect, x, y));

    // 위에서 본 지도 (앞뒤 위치) — 컨베이어 위 빈 곳
    const mr = pitMapRange();
    const m0 = S(0.2, 0.6), m1 = S(0.64, 0.6 - (0.44 * (mr.z1 - mr.z0)) / (mr.x1 - mr.x0));
    drawPitMap(ctx, { x: m0.x, y: m0.y, w: m1.x - m0.x, h: m1.y - m0.y }, game.crane, (id) => game.kinds[id], c);
  }, [plant, size]);

  const { game } = plant;
  const canMove = !game.over && game.crane.phase === "ready";
  const running = !plant.finished;

  const hold = (b: { dir: Dir; depth: Dir }) => {
    keysRef.current.button = b;
    setHeld(b);
  };
  const view2d = (
    <div ref={setWrapEl} className={sim.fill}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        style={{ width: size.w, height: size.h }}
        role="img"
        aria-label={`통합 라인: 남은 시도 ${game.attemptsLeft}번, 상자 ${plant.boxes.boxes.length}개, 검사 ${summary.shipped + summary.rejected}개, 출하 점수 ${shippedScore(plant)}점`}
      />
    </div>
  );

  const runTab = (
    <div className={sim.stack}>
      <section className={sim.sec} aria-label="조작반">
        <h3>조작반</h3>
        <div className={styles.controls}>
          <CraneMoveButtons held={held} hold={hold} disabled={!canMove} pressedClass={styles.pressed} />
          <button className={styles.primary} disabled={!canMove || game.attemptsLeft === 0} onClick={() => (dropRef.current = true)}>
            ⬇ 집기
          </button>
          <span role="group" aria-label="배속">
            {([1, 2, 4] as Speed[]).map((v) => (
              <button
                key={v}
                className={speed === v && running ? styles.pressed : undefined}
                disabled={!running}
                aria-pressed={speed === v}
                onClick={() => setSpeed(v)}
              >
                {v}×
              </button>
            ))}
          </span>
          <div className={styles.status}>
            <span>
              남은 시도{" "}
              <span className={styles.dots} role="img" aria-label={`${game.attemptsLeft}번`}>
                {Array.from({ length: ATTEMPTS }, (_, i) => (
                  <span key={i} className={i < game.attemptsLeft ? styles.dot : styles.dotUsed} />
                ))}
              </span>
            </span>
            <span className={styles.score}>
              출하 점수 <b>{shippedScore(plant)}</b>
            </span>
            <button onClick={restart}>↺ 새 게임</button>
          </div>
        </div>
        <p className={styles.hint}>
          키보드: <kbd>←</kbd> <kbd>→</kbd> 좌우, <kbd>↑</kbd> <kbd>↓</kbd> 안쪽·앞쪽, <kbd>스페이스</kbd> 집기. 흠 있는 인형(눈 하나·물어뜯긴
          자국)은 검사에서 걸러져 0점이에요.
        </p>
      </section>
      <NoticeBar notice={plant.notice} />
      <section className={sim.sec} aria-label="공정 진행">
        <h3>공정 진행 (검사 로봇)</h3>
        <div className={sim.steps}>
          {INSPECT_STEPS.map((st) => (
            <span key={st.id} className={plant.inspector.phase === st.id ? sim.now : undefined}>
              {st.label}
            </span>
          ))}
        </div>
      </section>
      <section className={sim.sec} aria-label="이번 판 검사 결과">
        <h3>검사 결과 (이번 판)</h3>
        <div className={sim.grid10}>
          {resultCells(plant).map((r, i) => (
            <div key={i} className={`${sim.cell} ${r ? sim[r] : ""}`}>
              {r === "ok" ? "OK" : r === "ng" ? "NG" : i + 1}
            </div>
          ))}
        </div>
      </section>
      <ResultCard p={plant} s={summary} onRestart={restart} />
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
            load={loadLineScene}
            state={() => plantRef.current}
            view={VIEW_3D}
            onFail={() => setCan3d(false)}
            fallback={view2d}
            ariaLabel="통합 라인 3D 장면. 마우스로 돌려 보고 확대할 수 있어요."
          />
        }
        inset={<VisionThumb p={plant} className={sim.inset} okClass={sim.ok} ngClass={sim.ng} />}
        hints={HINTS}
        tabs={[
          { id: "run", label: "운전", content: runTab },
          { id: "cam", label: "카메라", content: <LineCameraCard p={plant} /> },
          { id: "stat", label: "실적", content: <LineStatsCard p={plant} s={summary} /> },
          { id: "lot", label: "로트", content: <LotCard s={summary} /> },
          { id: "rank", label: "🏆", content: <RankingCard p={plant} gameKey={gameKey} /> },
        ]}
      />
    </div>
  );
}
