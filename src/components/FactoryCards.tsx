"use client";

import { useEffect, useRef } from "react";
import { type FactoryState, GRIP_TIME, RELEASE_TIME } from "@/lib/factory/factory";
import { PHASES, maskOutline, phaseIndex, summarize } from "@/lib/factory/display";
import type { Part } from "@/lib/factory/line";
import { DEFAULT_INSPECT, IMAGE_SIZE, type Verdict, hueDistance } from "@/lib/factory/vision";
import { VERDICT_LABEL } from "@/lib/factory/simStatus";
import styles from "./FactoryCards.module.css";

const ZOOM = 6; // 32px → 192px

/** 부품의 실제 상태 (화면에서 오판을 보여주는 용도 — 판정에는 쓰지 않음) */
function findPart(fs: FactoryState, id: number): Part | undefined {
  return (
    fs.line.parts.find((p) => p.id === id) ??
    (fs.cell.held?.part.id === id ? fs.cell.held.part : undefined) ??
    [...fs.bins.ok, ...fs.bins.ng].find((b) => b.part.id === id)?.part
  );
}

type Shot = NonNullable<FactoryState["lastShot"]>;

/** 촬영 이미지(32×32)를 zoom 배로 그리기, outline: 검사가 부품으로 본 영역 테두리 */
function drawShot(canvas: HTMLCanvasElement, shot: Shot, zoom: number, outline: boolean) {
  const dpr = window.devicePixelRatio || 1;
  const size = IMAGE_SIZE * zoom;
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
      ctx.fillRect(x * zoom, y * zoom, zoom, zoom);
    }
  }
  if (!outline) return;
  const segs = maskOutline(shot.result.mask, IMAGE_SIZE, IMAGE_SIZE);
  // 어떤 색 위에서도 보이게: 검은 굵은 선 위에 흰 가는 선
  for (const [w, color] of [[3, "rgba(0,0,0,0.75)"], [1.5, "#ffffff"]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.lineCap = "square";
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of segs) {
      ctx.moveTo(x1 * zoom, y1 * zoom);
      ctx.lineTo(x2 * zoom, y2 * zoom);
    }
    ctx.stroke();
  }
}

/** 시뮬레이터 왼쪽 아래 작은 창: 마지막 촬영 + 판정 한 줄 */
export function FactoryVisionThumb({ fs, className, okClass, ngClass }: { fs: FactoryState; className: string; okClass: string; ngClass: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shot = fs.lastShot;
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    if (shot) drawShot(c, shot, 4.5, true);
    else {
      const ctx = c.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#1a1c22";
        ctx.fillRect(0, 0, c.width, c.height);
      }
    }
  }, [shot]);
  const v = shot?.result.verdict;
  return (
    <div className={className}>
      <h4>📷 비전 카메라 ({IMAGE_SIZE}×{IMAGE_SIZE})</h4>
      <canvas ref={canvasRef} width={144} height={144} style={{ width: 144, height: 144 }} aria-hidden="true" />
      <p className={v === undefined ? undefined : v === "ok" ? okClass : ngClass}>
        {shot ? `${v === "ok" ? "✓" : "✕"} ${VERDICT_LABEL[v!]} (부품 #${shot.partId})` : "아직 촬영 전"}
      </p>
    </div>
  );
}

export function CameraCard({ fs }: { fs: FactoryState }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shot = fs.lastShot;

  // 촬영 이미지를 픽셀 그대로 확대 + 검사가 '부품'으로 본 영역 테두리
  useEffect(() => {
    if (canvasRef.current && shot) drawShot(canvasRef.current, shot, ZOOM, true);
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

const fmtPct = (v: number | null) => (v === null ? "–" : `${(v * 100).toFixed(1)}%`);

export function StatsCard({ fs }: { fs: FactoryState }) {
  const m = summarize(fs);
  const tiles: { name: string; value: string; note?: string; tone?: "pass" | "fail" }[] = [
    { name: "처리", value: `${m.processed}개`, note: `분당 ${m.perMinute.toFixed(1)}개` },
    { name: "정상 상자 / 불량 상자", value: `${m.ok} / ${m.ng}` },
    {
      name: "오판",
      value: `${m.misjudged}개`,
      note: m.misjudged ? `정상품 거부 ${m.falseReject}, 불량품 통과 ${m.escaped}` : `정확도 ${fmtPct(m.accuracy)}`,
      tone: m.misjudged ? "fail" : m.processed ? "pass" : undefined,
    },
    {
      name: "평균 사이클",
      value: m.avgCycle === null ? "–" : `${m.avgCycle.toFixed(1)}초`,
      note: `투입 간격 ${m.spawnInterval}초`,
    },
    { name: "벨트 위 대기", value: `${m.waiting}개` },
  ];

  return (
    <section className={styles.card} aria-label="집계">
      <h2 className={styles.title}>📊 집계</h2>
      <dl className={styles.tiles}>
        {tiles.map((t) => (
          <div key={t.name} className={styles.tile}>
            <dt className={styles.factName}>{t.name}</dt>
            <dd className={`${styles.tileValue} ${t.tone ? styles[t.tone] : ""}`}>
              {t.tone === "fail" ? "⚠ " : t.tone === "pass" ? "✓ " : ""}
              {t.value}
            </dd>
            {t.note && <dd className={styles.tileNote}>{t.note}</dd>}
          </div>
        ))}
      </dl>
      {m.bottleneck && (
        <p className={styles.notice}>
          ⚠ 병목: 로봇 한 사이클({m.avgCycle!.toFixed(1)}초)이 투입 간격({m.spawnInterval}초)보다 길어서 벨트에 부품이 쌓여요.
        </p>
      )}
      {m.accuracy !== null && m.misjudged === 0 && (
        <p className={styles.legend}>오판이 없어요. 카메라 잡음을 올리면 검사가 틀리기 시작하는 지점을 볼 수 있어요.</p>
      )}
    </section>
  );
}
