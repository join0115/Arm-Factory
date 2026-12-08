"use client";

import { useEffect, useRef, useState } from "react";
import { DEFAULT_ARM as ARM, forwardKinematics, jointPositions } from "@/lib/robotics/kinematics";
import { type View, fitView, worldToScreen } from "@/lib/robotics/view";
import { CHUTE_TIME, type ArcadeState, createArcade, runArcade } from "@/lib/crane/arcade";
import { DEFAULT_CRANE as C } from "@/lib/crane/crane";
import { ATTEMPTS } from "@/lib/crane/game";
import { type DollKind, PRIZES } from "@/lib/crane/prizes";
import { SHELF_X, TRAY } from "@/lib/crane/sorter";
import { addGameToRecord } from "@/lib/crane/display";
import { BagCard, DexCard, NoticeBar, SorterCard } from "./CraneCards";
import cardStyles from "./CraneCards.module.css";
import styles from "./CraneLab.module.css";
import { useCraneRecord } from "./useCraneRecord";

const WORLD = { minX: -0.55, maxX: 1.16, minY: -0.05, maxY: 0.64 };
const CABINET = { left: 0.355, right: 1.12, top: 0.58 };
const SHELF = { w: 0.1, h: 0.08 };
const PARTITION_X = C.exitX + C.exitW / 2; // 출구와 인형 더미 사이 칸막이

function cssVar(el: Element, name: string) {
  return getComputedStyle(el).getPropertyValue(name).trim();
}

/** 단순 도형 캐릭터: 동글이(원)·네모네(둥근 네모)·반짝별(별) + 눈 두 개 */
function drawDoll(ctx: CanvasRenderingContext2D, kind: DollKind, x: number, y: number, size: number, color: string, eye: string) {
  const r = size / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (PRIZES[kind].shape === "circle") {
    ctx.arc(x, y, r, 0, 2 * Math.PI);
  } else if (PRIZES[kind].shape === "square") {
    ctx.roundRect(x - r, y - r, size, size, size * 0.22);
  } else {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? r * 1.12 : r * 0.5;
      ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a) + r * 0.08);
    }
    ctx.closePath();
  }
  ctx.fill();
  ctx.fillStyle = eye;
  const er = Math.max(1.2, size * 0.07);
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(x + s * size * 0.17, y - size * 0.04, er, 0, 2 * Math.PI);
    ctx.fill();
  }
}

type Dir = -1 | 0 | 1;

export default function CraneLab() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [arcade, setArcade] = useState<ArcadeState>(() => createArcade(2026)); // 첫 판은 고정 시드(서버·브라우저 화면 일치), 새 게임부터 무작위
  const [size, setSize] = useState({ w: 900, h: 380 });
  const [held, setHeld] = useState<Dir>(0); // 화면 버튼으로 누르고 있는 방향 (표시용)
  const [gameKey, setGameKey] = useState(0); // 판 번호 (기록을 판마다 한 번만 저장)
  const { record, update } = useCraneRecord();
  const recordedRef = useRef(-1);

  // 판이 끝나는 순간 브라우저 기록에 한 번 저장
  const { over, score, caught } = arcade.game;
  useEffect(() => {
    if (!over || recordedRef.current === gameKey) return;
    recordedRef.current = gameKey;
    update((r) => addGameToRecord(r, score, caught));
  }, [over, score, caught, gameKey, update]);

  const restart = () => {
    setArcade(createArcade(Date.now() >>> 0));
    setGameKey((k) => k + 1);
  };

  // 입력: 키보드·버튼이 같이 쓰는 방향 / 집기(한 번만)
  const keysRef = useRef({ left: false, right: false, button: 0 as Dir });
  const dropRef = useRef(false);
  const dirNow = (): Dir => {
    const k = keysRef.current;
    if (k.button) return k.button;
    return k.left === k.right ? 0 : k.left ? -1 : 1;
  };

  // ── 캔버스 크기 ──
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      setSize({ w, h: Math.round(Math.min(500, Math.max(240, w * 0.42))) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── 키보드: ← → 누르는 동안 이동, 스페이스 집기 (글자 입력 칸에서는 무시) ──
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.key === "ArrowLeft") keysRef.current.left = true;
      else if (e.key === "ArrowRight") keysRef.current.right = true;
      else if (e.key === " " && !e.repeat) dropRef.current = true;
      else return;
      e.preventDefault(); // 페이지 스크롤 막기
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") keysRef.current.left = false;
      if (e.key === "ArrowRight") keysRef.current.right = false;
    };
    const blur = () => (keysRef.current = { left: false, right: false, button: 0 });
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  // ── 시간 흐르기: 계산은 runArcade(테스트됨) ──
  useEffect(() => {
    let raf = 0;
    let last: number | null = null;
    const frame = (now: number) => {
      const dt = last === null ? 0 : (now - last) / 1000;
      last = now;
      if (dt > 0) {
        const input = { dir: dirNow(), drop: dropRef.current };
        dropRef.current = false;
        setArcade((a) => runArcade(a, dt, input));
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
    const view: View = fitView(size.w, size.h, WORLD, 14);
    const S = (x: number, y: number) => worldToScreen(view, { x, y });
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
      eye: cssVar(canvas, "--doll-eye"),
      doll: {
        common: cssVar(canvas, "--doll-common"),
        uncommon: cssVar(canvas, "--doll-uncommon"),
        rare: cssVar(canvas, "--doll-rare"),
      } as Record<DollKind, string>,
    };
    const doll = (kind: DollKind, x: number, y: number) => {
      const p = S(x, y);
      drawDoll(ctx, kind, p.x, p.y, px(PRIZES[kind].w), c.doll[kind], c.eye);
    };
    const { game, sorter, chute } = arcade;
    const crane = game.crane;

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, size.w, size.h);
    ctx.font = "12px system-ui, sans-serif";
    ctx.textAlign = "center";

    // 바닥
    const g0 = S(WORLD.minX, 0), g1 = S(WORLD.maxX, 0);
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(g0.x, g0.y);
    ctx.lineTo(g1.x, g1.y);
    ctx.stroke();

    // 진열대 3칸 (희귀도별) + 정리된 인형
    for (const k of ["common", "uncommon", "rare"] as DollKind[]) {
      const x = SHELF_X[k];
      const tl = S(x - SHELF.w / 2, SHELF.h), br = S(x + SHELF.w / 2, 0);
      ctx.strokeStyle = c.frame;
      ctx.lineWidth = 3;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(tl.x, tl.y);
      ctx.lineTo(tl.x, br.y);
      ctx.lineTo(br.x, br.y);
      ctx.lineTo(br.x, tl.y);
      ctx.stroke();
      const items = sorter.shelves[k];
      const mini = 0.026;
      items.slice(-6).forEach((_, i) => {
        const col = i % 3, row = Math.floor(i / 3);
        const p = S(x - 0.03 + col * 0.03, 0.017 + row * 0.03);
        drawDoll(ctx, k, p.x, p.y, px(mini), c.doll[k], c.eye);
      });
      ctx.fillStyle = c.text;
      ctx.fillText(`${PRIZES[k].rarity} ${items.length}`, (tl.x + br.x) / 2, br.y + 16);
    }

    // 받침대 + 미끄럼틀
    const trayL = S(TRAY.x - 0.05, TRAY.y), trayR = S(TRAY.x + 0.05, TRAY.y);
    ctx.strokeStyle = c.metal;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(trayL.x, trayL.y);
    ctx.lineTo(trayR.x, trayR.y);
    const chuteEnd = S(C.exitX, 0.01);
    ctx.lineTo(chuteEnd.x, chuteEnd.y);
    ctx.stroke();
    for (const x of [TRAY.x - 0.04, TRAY.x + 0.04]) {
      const a = S(x, TRAY.y), z = S(x, 0);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(z.x, z.y);
      ctx.stroke();
    }

    // 유리 기계: 몸체·칸막이·레일
    const ctl = S(CABINET.left, CABINET.top), cbr = S(CABINET.right, 0);
    ctx.fillStyle = c.glass;
    ctx.fillRect(ctl.x, ctl.y, cbr.x - ctl.x, cbr.y - ctl.y);
    ctx.strokeStyle = c.frame;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ctl.x, S(0, 0.05).y); // 왼쪽 벽 아래는 출구 구멍
    ctx.lineTo(ctl.x, ctl.y);
    ctx.lineTo(cbr.x, ctl.y);
    ctx.lineTo(cbr.x, cbr.y);
    ctx.lineTo(S(PARTITION_X, 0).x, cbr.y);
    ctx.stroke();
    const pt = S(PARTITION_X, 0.09), pb = S(PARTITION_X, 0);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
    const r0 = S(C.railMin - 0.03, C.railY), r1 = S(C.railMax + 0.03, C.railY);
    ctx.strokeStyle = c.rail;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(r0.x, r0.y);
    ctx.lineTo(r1.x, r1.y);
    ctx.stroke();
    ctx.fillStyle = c.text;
    ctx.fillText("출구", S(C.exitX, 0).x, S(0, 0).y + 16);

    // 인형 더미
    for (const it of crane.pit) doll(game.kinds[it.id], it.x, it.h / 2);

    // 미끄럼틀 위 인형 (출구 → 받침대)
    for (const ch of chute) {
      const s = Math.min(1, ch.t / CHUTE_TIME);
      const h = PRIZES[ch.kind].h;
      doll(ch.kind, C.exitX + (TRAY.x - C.exitX) * s, h / 2 + (TRAY.y + 0.004) * s);
    }
    // 받침대에서 기다리는 인형 (맨 앞이 집는 자리, 나머지는 옆에 대기)
    sorter.queue.forEach((q, i) => doll(q.kind, TRAY.x + i * 0.025, TRAY.y + PRIZES[q.kind].h / 2));

    // 크레인: 대차 · 줄 · 집게 (+ 잡은 인형)
    const L = C.railY - crane.clawY;
    const clawX = crane.x + L * Math.sin(crane.theta);
    const clawY = C.railY - L * Math.cos(crane.theta);
    const trolley = S(crane.x, C.railY);
    ctx.fillStyle = c.metal;
    ctx.fillRect(trolley.x - 14, trolley.y - 6, 28, 12);
    const tip = S(clawX, clawY);
    const top = S(clawX, clawY + 0.045);
    ctx.strokeStyle = c.metal;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(trolley.x, trolley.y + 6);
    ctx.lineTo(top.x, top.y);
    ctx.stroke();
    if (crane.held) doll(game.kinds[crane.held.id], clawX, clawY);
    const closing = crane.phase === "close" ? crane.timer / C.closeTime : 0;
    const closed = crane.phase === "lift" || crane.phase === "carry" ? 1 : closing;
    const spread = px(0.045) * (1 - closed) + px((crane.held?.w ?? 0.02) / 2 + 0.004) * closed;
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.fillStyle = c.metal;
    ctx.fillRect(top.x - 9, top.y - 4, 18, 7);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(top.x + s * 6, top.y + 2);
      ctx.lineTo(top.x + s * spread, top.y + (tip.y - top.y) * 0.55);
      ctx.lineTo(top.x + s * spread * 0.55, tip.y);
      ctx.stroke();
    }

    // 정리 로봇팔
    const q = sorter.q;
    const o = S(0, 0);
    ctx.fillStyle = c.joint;
    ctx.fillRect(o.x - 24, o.y - 4, 48, 12);
    const pts = jointPositions(ARM, q).map((p) => S(p.x, p.y));
    const widths = [14, 10, 7];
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
      ctx.arc(pts[i].x, pts[i].y, [10, 8, 6][i], 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
    const pose = forwardKinematics(ARM, q);
    if (sorter.held) doll(sorter.held.kind, pose.x, pose.y);
    const end = pts[3];
    const half = px(sorter.held ? PRIZES[sorter.held.kind].w : 0.06) / 2;
    const gs = sorter.gripper === "open" ? half + 7 : half + 2;
    ctx.strokeStyle = c.joint;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (const s of [1, -1]) {
      ctx.moveTo(end.x - s * 0, end.y - half * 0.6);
      ctx.lineTo(end.x + s * gs, end.y - half * 0.6);
      ctx.lineTo(end.x + s * gs, end.y + half);
    }
    ctx.stroke();
  }, [arcade, size]);

  const { game } = arcade;
  const canMove = !game.over && game.crane.phase === "ready";

  // 화면 버튼: 누르고 있는 동안 이동 (이벤트 처리 안에서만 ref 를 바꿈)
  const hold = (d: Dir) => {
    keysRef.current.button = d;
    setHeld(d);
  };

  return (
    <div className={styles.lab}>
      <div ref={wrapRef} className={styles.canvasWrap}>
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          style={{ width: size.w, height: size.h }}
          role="img"
          aria-label={`인형뽑기 기계: 더미에 인형 ${game.crane.pit.length}개, 남은 시도 ${game.attemptsLeft}번, 점수 ${game.score}점`}
        />
      </div>

      <div className={styles.controls}>
        <button
          className={held === -1 ? styles.pressed : undefined}
          disabled={!canMove}
          aria-label="왼쪽으로 이동 (누르고 있기)"
          onPointerDown={() => hold(-1)}
          onPointerUp={() => hold(0)}
          onPointerLeave={() => hold(0)}
          onPointerCancel={() => hold(0)}
          onContextMenu={(e) => e.preventDefault()}
        >
          ◀ 왼쪽
        </button>
        <button
          className={held === 1 ? styles.pressed : undefined}
          disabled={!canMove}
          aria-label="오른쪽으로 이동 (누르고 있기)"
          onPointerDown={() => hold(1)}
          onPointerUp={() => hold(0)}
          onPointerLeave={() => hold(0)}
          onPointerCancel={() => hold(0)}
          onContextMenu={(e) => e.preventDefault()}
        >
          오른쪽 ▶
        </button>
        <button className={styles.primary} disabled={!canMove || game.attemptsLeft === 0} onClick={() => (dropRef.current = true)}>
          ⬇ 집기
        </button>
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
            점수 <b>{game.score}</b>
          </span>
          <button onClick={restart}>↺ 새 게임</button>
        </div>
      </div>
      <p className={styles.hint}>
        키보드: <kbd>←</kbd> <kbd>→</kbd> 누르고 있는 동안 이동, <kbd>스페이스</kbd> 집기. 인형 한가운데를 노릴수록 잘 잡혀요.
      </p>
      <NoticeBar notice={arcade.notice} />

      <div className={cardStyles.cards}>
        <BagCard arcade={arcade} record={record} onRestart={restart} />
        <SorterCard arcade={arcade} />
        <DexCard />
      </div>
    </div>
  );
}
