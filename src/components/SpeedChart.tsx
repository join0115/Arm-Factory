"use client";

import { useEffect, useRef, useState } from "react";
import { type Joints, toDeg } from "@/lib/robotics/kinematics";
import { type SpeedSample, nearestSample, peakSpeeds } from "@/lib/robotics/speedLog";
import styles from "./SpeedChart.module.css";

export const SPEED_WINDOW = 8; // 최근 몇 초를 보여줄지

interface Props {
  log: SpeedSample[];
  limits: Joints; // 관절별 속도 한계 (rad/s, 100% 기준)
  names: string[];
}

const PANEL_H = 64;
const LINK_VARS = ["--link-1", "--link-2", "--link-3"];

/**
 * 관절 속도 그래프 — 관절마다 작은 그래프 하나 (small multiples).
 * 세 선을 한 그래프에 겹치면 파랑(J1)·보라(J3)가 적록색약에서 구분되지 않아(검증 스크립트 ΔE 0.4)
 * 관절마다 나누고 제목으로 구분한다. 색은 팔 그림의 링크 색과 같아 '어느 관절인지'를 이어준다.
 * 각 그래프에는 그 관절의 속도 한계선(점선)이 있어 한계를 지키는지가 바로 보인다.
 */
export default function SpeedChart({ log, limits, names }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const [width, setWidth] = useState(600);
  const [hoverT, setHoverT] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const tLast = log.at(-1)?.t ?? 0;
  const t1 = Math.max(SPEED_WINDOW, tLast);
  const t0 = t1 - SPEED_WINDOW;
  const hovered = hoverT === null ? null : nearestSample(log, hoverT);
  const shown = hovered ?? log.at(-1) ?? null; // 제목 옆 숫자: 마우스 위치 값, 없으면 지금 값
  const peaks = peakSpeeds(log);

  useEffect(() => {
    const dpr = window.devicePixelRatio || 1;
    canvasRefs.current.forEach((canvas, i) => {
      if (!canvas) return;
      canvas.width = width * dpr;
      canvas.height = PANEL_H * dpr;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const css = (n: string) => getComputedStyle(canvas).getPropertyValue(n).trim();
      const c = { bg: css("--canvas-bg"), grid: css("--canvas-grid"), muted: css("--muted"), line: css(LINK_VARS[i]) };

      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, width, PANEL_H);

      const yMax = limits[i] * 1.15;
      const X = (t: number) => ((t - t0) / (t1 - t0)) * width;
      const Y = (v: number) => PANEL_H / 2 - (v / yMax) * (PANEL_H / 2 - 4);

      // 0 선 (흐리게)
      ctx.strokeStyle = c.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Y(0));
      ctx.lineTo(width, Y(0));
      ctx.stroke();

      // 한계선 ±vMax (점선) + 값
      ctx.strokeStyle = c.muted;
      ctx.globalAlpha = 0.6;
      ctx.setLineDash([3, 4]);
      for (const v of [limits[i], -limits[i]]) {
        ctx.beginPath();
        ctx.moveTo(0, Y(v));
        ctx.lineTo(width, Y(v));
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.fillStyle = c.muted;
      ctx.font = "10px system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(`한계 ±${Math.round(toDeg(limits[i]))}°/s`, width - 4, Y(limits[i]) - 3);
      ctx.textAlign = "start";

      // 속도 선
      ctx.strokeStyle = c.line;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.beginPath();
      log.forEach((s, k) => {
        const x = X(s.t);
        const y = Y(s.qd[i]);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // 마우스 위치: 세로선 + 점 (바탕색 테두리로 선과 분리)
      if (hovered) {
        const x = X(hovered.t);
        ctx.strokeStyle = c.muted;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, PANEL_H);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, Y(hovered.qd[i]), 4, 0, 2 * Math.PI);
        ctx.fillStyle = c.line;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = c.bg;
        ctx.stroke();
      }
    });
  }, [log, width, limits, t0, t1, hovered]);

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHoverT(t0 + ((e.clientX - r.left) / r.width) * (t1 - t0));
  };

  // 바깥 틀은 항상 그린다 — 폭 감시(ResizeObserver)가 처음부터 붙어 있어야 기록이 생겼을 때 폭이 맞음
  return (
    <div ref={wrapRef} className={styles.chart}>
      {log.length === 0 ? (
        <p className={styles.empty}>
          ▶ 재생하면 관절 속도가 여기 그려져요. 가속 → 등속 → 감속의 사다리꼴 모양과 한계선을 볼 수 있어요.
        </p>
      ) : (
        <>
          {names.map((name, i) => (
            <figure key={name} className={styles.panel}>
              <figcaption className={styles.head}>
                <span className={styles.name}>
                  <span className={styles.swatch} style={{ background: `var(${LINK_VARS[i]})` }} aria-hidden />
                  {name}
                </span>
                <span className={styles.value}>{shown ? `${toDeg(shown.qd[i]).toFixed(0)}°/s` : "–"}</span>
              </figcaption>
              <canvas
                ref={(el) => {
                  canvasRefs.current[i] = el;
                }}
                className={styles.canvas}
                style={{ width, height: PANEL_H }}
                onPointerMove={onMove}
                onPointerLeave={() => setHoverT(null)}
                role="img"
                aria-label={`${name} 속도: 최근 ${SPEED_WINDOW}초 최고 ${toDeg(peaks[i]).toFixed(0)}°/s, 한계 ${toDeg(limits[i]).toFixed(0)}°/s`}
              />
            </figure>
          ))}
          <div className={styles.axis}>
            <span>{hovered ? `재생 ${hovered.t.toFixed(1)}초` : `${SPEED_WINDOW}초 전`}</span>
            <span>지금</span>
          </div>

          <details className={styles.table}>
            <summary>최근 {SPEED_WINDOW}초 최고 속도 표</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">관절</th>
                  <th scope="col">최고 속도</th>
                  <th scope="col">한계</th>
                  <th scope="col">사용률</th>
                </tr>
              </thead>
              <tbody>
                {names.map((name, i) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    <td>{toDeg(peaks[i]).toFixed(1)}°/s</td>
                    <td>{toDeg(limits[i]).toFixed(0)}°/s</td>
                    <td>{Math.round((peaks[i] / limits[i]) * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </div>
  );
}
