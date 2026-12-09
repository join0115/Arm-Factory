"use client";

import { useEffect, useRef } from "react";
import { maskOutline } from "@/lib/factory/display";
import { hueDistance } from "@/lib/factory/vision";
import { ATTEMPTS, MAX_SCORE } from "@/lib/crane/game";
import { type DollKind, PRIZES } from "@/lib/crane/prizes";
import { DOLL_HUE, DOLL_IMAGE_SIZE, DOLL_INSPECT } from "@/lib/line/dollVision";
import { SHOOT_TIME, binFor } from "@/lib/line/inspector";
import { BIN_LABEL, DEFECT_LABEL, type PlantState, shippedScore } from "@/lib/line/plant";
import type { LineSummary, LotSummary } from "@/lib/line/stats";
import { DollIcon } from "./CraneCards";
import styles from "./FactoryCards.module.css";
import lineStyles from "./LineCards.module.css";

const ZOOM = 4;
const KIND_BY_SHAPE: Record<DollKind, string> = { common: "원", uncommon: "네모", rare: "별" };
const STATUS_LABEL: Record<LotSummary["status"], string> = {
  filling: "채우는 중",
  moving: "이동 중",
  waiting: "대기",
  unloading: "하역 중",
  done: "완료",
};

type Shot = NonNullable<PlantState["inspector"]["lastShot"]>;

/** 촬영 이미지(48×48)를 zoom 배로 그리기, outline: 카메라가 인형으로 본 영역 테두리 */
function drawShot(canvas: HTMLCanvasElement, shot: Shot, zoom: number, outline: boolean) {
  const N = DOLL_IMAGE_SIZE;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = N * zoom * dpr;
  canvas.height = N * zoom * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const d = shot.image.data;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 3;
      ctx.fillStyle = `rgb(${d[i]} ${d[i + 1]} ${d[i + 2]})`;
      ctx.fillRect(x * zoom, y * zoom, zoom, zoom);
    }
  }
  if (!outline || !shot.result.mask.length) return;
  const segs = maskOutline(shot.result.mask, N, N);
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
export function VisionThumb({ p, className, okClass, ngClass }: { p: PlantState; className: string; okClass: string; ngClass: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shot = p.inspector.lastShot;
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    if (shot) drawShot(c, shot, 3, false);
    else {
      const ctx = c.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#1a1c22";
        ctx.fillRect(0, 0, c.width, c.height);
      }
    }
  }, [shot]);
  const bin = shot ? binFor(shot.result) : null;
  return (
    <div className={className}>
      <h4>📷 비전 카메라 ({DOLL_IMAGE_SIZE}×{DOLL_IMAGE_SIZE})</h4>
      <canvas ref={canvasRef} width={144} height={144} style={{ width: 144, height: 144 }} aria-hidden="true" />
      <p className={bin === null ? undefined : bin === "reject" ? ngClass : okClass}>
        {shot ? `${bin === "reject" ? "✕" : "✓"} ${BIN_LABEL[bin!]} (L-${shot.doll.lot})` : "아직 촬영 전"}
      </p>
    </div>
  );
}

export function LineCameraCard({ p }: { p: PlantState }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shot = p.inspector.lastShot;

  // 촬영 이미지를 픽셀 그대로 확대 + 카메라가 '인형'으로 본 영역 테두리 (구멍 = 눈)
  useEffect(() => {
    if (canvasRef.current && shot) drawShot(canvasRef.current, shot, ZOOM, true);
  }, [shot]);

  if (!shot) {
    return (
      <section className={styles.card} aria-label="카메라 화면">
        <h2 className={styles.title}>📷 검사 카메라</h2>
        <p className={styles.empty}>
          아직 찍은 인형이 없어요. 뽑은 인형은 상자에 담겨 바로 컨베이어로 오고, 로봇이 하나씩 카메라 위에 {SHOOT_TIME}초 멈춰 찍어요.
        </p>
      </section>
    );
  }

  const r = shot.result;
  const truth = shot.doll;
  const wrong = r.kind !== truth.kind || r.defect !== truth.defect;
  const holesOk = r.holes === 2;
  const asymOk = r.asym <= DOLL_INSPECT.asymMax;
  const dHue = r.kind ? hueDistance(r.hue, DOLL_HUE[r.kind]) : null;
  const verdictText = r.kind ? `${PRIZES[r.kind].name} · ${DEFECT_LABEL[r.defect]}` : DEFECT_LABEL[r.defect];
  const bin = binFor(r); // 검사 로봇과 같은 함수로 칸 결정

  return (
    <section className={styles.card} aria-label="검사 카메라">
      <h2 className={styles.title}>📷 검사 카메라 (L-{truth.lot})</h2>
      <div className={styles.shot}>
        <canvas
          ref={canvasRef}
          className={styles.pixels}
          style={{ width: DOLL_IMAGE_SIZE * ZOOM, height: DOLL_IMAGE_SIZE * ZOOM }}
          role="img"
          aria-label={`인형 촬영 이미지 ${DOLL_IMAGE_SIZE}×${DOLL_IMAGE_SIZE}, 판정 ${verdictText}`}
        />
        <div className={styles.facts}>
          <div className={styles.fact}>
            <span className={styles.factName}>
              채움률 → 종류 (별 &lt; {DOLL_INSPECT.starMax}, 원 &lt; {DOLL_INSPECT.circleMax}, 그 위 네모)
            </span>
            <span className={styles.factValue}>
              {r.fill.toFixed(3)} → {r.kind ? KIND_BY_SHAPE[r.kind] : "?"}
            </span>
          </div>
          <div className={styles.fact}>
            <span className={styles.factName}>구멍 수 = 눈 (정상 2)</span>
            <span className={`${styles.factValue} ${holesOk ? styles.pass : styles.fail}`}>
              {holesOk ? "✓" : "✕"} {r.holes}개
            </span>
          </div>
          <div className={styles.fact}>
            <span className={styles.factName}>좌우 비대칭 = 찢김 (기준 {DOLL_INSPECT.asymMax} 이하)</span>
            <span className={`${styles.factValue} ${asymOk ? styles.pass : styles.fail}`}>
              {asymOk ? "✓" : "✕"} {r.asym.toFixed(3)}
            </span>
          </div>
          <div className={styles.fact}>
            <span className={styles.factName}>색상 확인 (종류 색 ± {DOLL_INSPECT.hueTolerance}°)</span>
            <span className={`${styles.factValue} ${dHue !== null && dHue <= DOLL_INSPECT.hueTolerance ? styles.pass : styles.fail}`}>
              {Math.round(r.hue)}°{dHue !== null ? ` (차이 ${Math.round(dHue)}°)` : ""}
            </span>
          </div>
          <div className={`${styles.verdict} ${bin === "reject" ? styles.fail : styles.pass}`}>
            판정: {verdictText} → {BIN_LABEL[bin]}
          </div>
          <div className={wrong ? styles.fail : styles.factName}>
            실제: {PRIZES[truth.kind].name} · {DEFECT_LABEL[truth.defect]}
            {wrong && " ⚠ 오판"}
          </div>
        </div>
      </div>
      <p className={styles.legend}>흰 테두리 = 카메라가 인형이라고 본 픽셀. 안쪽에 갇힌 어두운 조각이 눈(구멍)이에요.</p>
    </section>
  );
}

export function LotCard({ s }: { s: LineSummary }) {
  return (
    <section className={styles.card} aria-label="로트 추적">
      <h2 className={styles.title}>📦 로트 추적</h2>
      <ul className={lineStyles.lots}>
        {s.lots.map((l) => (
          <li key={l.lot} className={lineStyles.lot}>
            <b>L-{l.lot}</b>
            <span>{l.total}개</span>
            <span>
              <span className={styles.pass}>✓ {l.shipped}</span> <span className={styles.fail}>✕ {l.rejected}</span>
            </span>
            <span className={l.status === "done" ? styles.factName : lineStyles.status}>{STATUS_LABEL[l.status]}</span>
          </li>
        ))}
      </ul>
      <p className={styles.legend}>상자 하나 = 로트 하나. 인형을 뽑으면 바로 상자에 담겨 출발하고, 불량이 나오면 어느 상자에서 나왔는지 바로 알 수 있어요.</p>
    </section>
  );
}

export function LineStatsCard({ p, s }: { p: PlantState; s: LineSummary }) {
  const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
  const tiles: { name: string; value: string; note?: string; tone?: "pass" | "fail" }[] = [
    { name: "출하 (진열대)", value: `${s.shipped}개`, note: `출하 점수 ${shippedScore(p)}점` },
    { name: "불량함", value: `${s.rejected}개` },
    { name: "수율", value: pct(s.yieldRate), note: "출하 ÷ 검사" },
    { name: "검사 정확도", value: pct(s.accuracy), note: `오판 ${s.misjudged}개` },
    { name: "불량 유출", value: `${s.escaped}개`, note: "불량인데 출하됨", tone: s.escaped ? "fail" : undefined },
    { name: "정상 폐기", value: `${s.falseReject}개`, note: "정상인데 불량함", tone: s.falseReject ? "fail" : undefined },
  ];
  const waiting = s.lots.filter((l) => l.status === "waiting").length;
  return (
    <section className={styles.card} aria-label="라인 실적">
      <h2 className={styles.title}>📊 라인 실적</h2>
      <dl className={styles.tiles}>
        {tiles.map((t) => (
          <div key={t.name} className={styles.tile}>
            <dt className={styles.factName}>{t.name}</dt>
            <dd className={`${styles.tileValue} ${t.tone ? styles[t.tone] : ""}`}>
              {t.tone === "fail" ? "⚠ " : ""}
              {t.value}
            </dd>
            {t.note && <dd className={styles.tileNote}>{t.note}</dd>}
          </div>
        ))}
      </dl>
      {waiting > 0 && (
        <p className={styles.notice}>
          🧱 병목: 검사 로봇. 한 사이클(집기→촬영→분류)이 약 9.5초라 상자 {waiting}개가 컨베이어에서 기다리고 있어요.
        </p>
      )}
    </section>
  );
}

export function ResultCard({
  p,
  s,
  onRestart,
}: {
  p: PlantState;
  s: LineSummary;
  onRestart: () => void;
}) {
  const { game } = p;
  const kinds: DollKind[] = ["common", "uncommon", "rare"];
  const left = p.inspector.records.length < game.caught.length ? game.caught.length - p.inspector.records.length : 0;
  return (
    <section className={styles.card} aria-label="판 결과">
      <h2 className={styles.title}>🏁 {p.finished ? "이번 판 결과" : game.over ? "정산 중" : "진행 상황"}</h2>
      <ul className={lineStyles.bag}>
        {kinds.map((k) => (
          <li key={k} className={lineStyles.bagItem}>
            <DollIcon kind={k} />
            <span>
              {PRIZES[k].name} <b>×{p.inspector.bins[k].length}</b>
            </span>
          </li>
        ))}
        <li className={lineStyles.bagItem}>
          ✕ 불량함 <b>×{p.inspector.bins.reject.length}</b>
        </li>
      </ul>
      {p.finished ? (
        <div className={lineStyles.result}>
          <div className={lineStyles.finalScore}>
            {shippedScore(p)}
            <span className={styles.tileNote}> / {MAX_SCORE}점</span>
          </div>
          <p className={styles.tileNote}>
            {ATTEMPTS}번 중 {game.caught.length}개 뽑아 {s.shipped}개 출하 (수율 {s.yieldRate === null ? "—" : `${Math.round(s.yieldRate * 100)}%`}).
          </p>
          <button className={lineStyles.restart} onClick={onRestart}>
            ↺ 다시 하기
          </button>
        </div>
      ) : game.over ? (
        <p className={styles.tileNote}>
          시도를 다 썼어요. 라인에 남은 인형 {left}개를 검사하는 중이에요.
        </p>
      ) : (
        <p className={styles.tileNote}>
          출하 점수 <b>{shippedScore(p)}점</b>. 검사를 통과해 진열대에 놓인 인형만 점수가 돼요.
        </p>
      )}
    </section>
  );
}
