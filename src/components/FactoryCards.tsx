"use client";

import { useEffect, useRef } from "react";
import { type FactoryState, GRIP_TIME, RELEASE_TIME } from "@/lib/factory/factory";
import { PHASES, maskOutline, phaseIndex } from "@/lib/factory/display";
import type { Part } from "@/lib/factory/line";
import { DEFAULT_INSPECT, IMAGE_SIZE, type Verdict, hueDistance } from "@/lib/factory/vision";
import styles from "./FactoryCards.module.css";

const ZOOM = 6; // 32px → 192px
const VERDICT_LABEL: Record<Verdict, string> = { ok: "정상", chipped: "깨짐", color: "색 불량" };

/** 부품의 실제 상태 (화면에서 오판을 보여주는 용도 — 판정에는 쓰지 않음) */
function findPart(fs: FactoryState, id: number): Part | undefined {
  return (
    fs.line.parts.find((p) => p.id === id) ??
    (fs.cell.held?.part.id === id ? fs.cell.held.part : undefined) ??
    [...fs.bins.ok, ...fs.bins.ng].find((b) => b.part.id === id)?.part
  );
}

export function CameraCard({ fs }: { fs: FactoryState }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shot = fs.lastShot;

  // 촬영 이미지를 픽셀 그대로 확대 + 검사가 '부품'으로 본 영역 테두리
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !shot) return;
    const dpr = window.devicePixelRatio || 1;
    const size = IMAGE_SIZE * ZOOM;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const d = shot.image.data;
    for (let y = 0; y < IMAGE_SIZE; y++) {
      for (let x = 0; x < IMAGE_SIZE; x++) {
        const i = (y * IMAGE_SIZE + x) * 3;
        ctx.fillStyle = `rgb(${d[i]} ${d[i + 1]} ${d[i + 2]})`;
        ctx.fillRect(x * ZOOM, y * ZOOM, ZOOM, ZOOM);
      }
    }
    const segs = maskOutline(shot.result.mask, IMAGE_SIZE, IMAGE_SIZE);
    // 어떤 색 위에서도 보이게: 검은 굵은 선 위에 흰 가는 선
    for (const [w, color] of [[3, "rgba(0,0,0,0.75)"], [1.5, "#ffffff"]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.lineCap = "square";
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of segs) {
        ctx.moveTo(x1 * ZOOM, y1 * ZOOM);
        ctx.lineTo(x2 * ZOOM, y2 * ZOOM);
      }
      ctx.stroke();
    }
  }, [shot]);

  if (!shot) {
    return (
      <section className={styles.card} aria-label="카메라 화면">
        <h2 className={styles.title}>📷 카메라 화면</h2>
        <p className={styles.empty}>
          아직 찍은 부품이 없어요. ▶ 시작을 누르면 카메라 밑을 지나는 부품을 한 장씩 찍어 검사해요.
        </p>
      </section>
    );
  }

  const r = shot.result;
  const fillOk = r.fill >= DEFAULT_INSPECT.fillMin;
  const dHue = hueDistance(r.hue, DEFAULT_INSPECT.refHue);
  const hueOk = dHue <= DEFAULT_INSPECT.hueTolerance;
  const part = findPart(fs, shot.partId);
  const truth: Verdict | undefined = part && (part.defect === "none" ? "ok" : part.defect);
  const wrong = truth !== undefined && truth !== r.verdict;

  return (
    <section className={styles.card} aria-label="카메라 화면">
      <h2 className={styles.title}>📷 카메라 화면 (부품 #{shot.partId})</h2>
      <div className={styles.shot}>
        <canvas
          ref={canvasRef}
          className={styles.pixels}
          style={{ width: IMAGE_SIZE * ZOOM, height: IMAGE_SIZE * ZOOM }}
          role="img"
          aria-label={`부품 ${shot.partId} 촬영 이미지 32×32, 판정 ${VERDICT_LABEL[r.verdict]}`}
        />
        <div className={styles.facts}>
          <div className={styles.fact}>
            <span className={styles.factName}>채움률 (기준 {DEFAULT_INSPECT.fillMin} 이상)</span>
            <span className={`${styles.factValue} ${fillOk ? styles.pass : styles.fail}`}>
              {fillOk ? "✓" : "✕"} {r.fill.toFixed(3)}
            </span>
          </div>
          <div className={styles.fact}>
            <span className={styles.factName}>
              색상 (기준 {DEFAULT_INSPECT.refHue}° ± {DEFAULT_INSPECT.hueTolerance}°)
            </span>
            <span className={`${styles.factValue} ${hueOk ? styles.pass : styles.fail}`}>
              {hueOk ? "✓" : "✕"} {Math.round(r.hue)}° (차이 {Math.round(dHue)}°)
            </span>
          </div>
          <div className={styles.fact}>
            <span className={styles.factName}>부품 픽셀</span>
            <span className={styles.factValue}>{r.pixels}개</span>
          </div>
          <div className={`${styles.verdict} ${r.verdict === "ok" ? styles.pass : styles.fail}`}>
            판정: {r.verdict === "ok" ? "✓" : "✕"} {VERDICT_LABEL[r.verdict]}
          </div>
          {truth && (
            <div className={wrong ? styles.fail : styles.factName}>
              실제: {VERDICT_LABEL[truth]}
              {wrong && " ⚠ 오판"}
            </div>
          )}
        </div>
      </div>
      <p className={styles.legend}>흰 테두리 = 검사가 부품이라고 본 픽셀 (사각형을 덜 채우면 깨짐)</p>
    </section>
  );
}

export function RobotCard({ fs }: { fs: FactoryState }) {
  const { cell } = fs;
  const now = phaseIndex(cell.phase);
  const info = PHASES[now];
  // 단계 진행률: 이동 단계는 경로 시간, 집기·놓기는 그리퍼 시간
  let progress: number | null = null;
  if (cell.motion) progress = cell.motion.play.t / cell.motion.prog.segments[0].duration;
  else if (cell.phase === "grip") progress = cell.timer / GRIP_TIME;
  else if (cell.phase === "release") progress = cell.timer / RELEASE_TIME;

  return (
    <section className={styles.card} aria-label="로봇 상태">
      <h2 className={styles.title}>🦾 로봇 상태</h2>
      <ol className={styles.steps}>
        {PHASES.map((p, i) => (
          <li key={p.id} className={i === now ? `${styles.step} ${styles.stepNow}` : styles.step} aria-current={i === now ? "step" : undefined}>
            {p.label}
          </li>
        ))}
      </ol>
      <p className={styles.now}>
        <b>{info.label}</b> — {info.desc}
      </p>
      {progress !== null && (
        <div className={styles.bar} role="progressbar" aria-label={`${info.label} 진행`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <div className={styles.barFill} style={{ width: `${Math.min(100, progress * 100)}%` }} />
        </div>
      )}
      <p className={styles.held}>
        {cell.held
          ? `들고 있는 부품 #${cell.held.part.id} → ${cell.held.verdict === "ok" ? "정상" : "불량"} 상자 (판정: ${VERDICT_LABEL[cell.held.verdict]})`
          : "들고 있는 부품 없음"}
      </p>
    </section>
  );
}
