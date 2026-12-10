"use client";

import { useState } from "react";
import { type Oee } from "@/lib/dashboard/oee";
import { cfgText, sameCfg } from "@/lib/dashboard/labels";
import { SHIFT, type ShiftConfig } from "@/lib/dashboard/stops";
import Charts from "./charts";
import { useShiftRun } from "./useShiftRun";
import styles from "./Dashboard.module.css";

const DEFAULT: ShiftConfig = { seed: 2026, recalEvery: 2 * 3600, linSpeed: 50 };
const RECAL_OPTIONS: { label: string; value: number | null }[] = [
  { label: "2시간", value: 2 * 3600 },
  { label: "4시간", value: 4 * 3600 },
  { label: "안 함", value: null },
];
const SPEED_OPTIONS: (50 | 100)[] = [50, 100];

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const hm = (s: number) => `${Math.floor(s / 3600)}시간 ${Math.floor((s % 3600) / 60)}분`;

/** 이전 결과 대비 변화: 화살표 + 부호 + 색 (색만으로 구분하지 않음). 높을수록 좋은 지표만 씀 */
function Delta({ now, before }: { now: number; before: number | undefined }) {
  if (before === undefined) return null;
  const d = (now - before) * 100;
  if (Math.abs(d) < 0.05) return <span className={styles.deltaSame}>이전과 같음</span>;
  const up = d > 0;
  return (
    <span className={up ? styles.deltaUp : styles.deltaDown}>
      {up ? "▲" : "▼"} {up ? "+" : "−"}
      {Math.abs(d).toFixed(1)}%p <span className={styles.deltaNote}>이전보다</span>
    </span>
  );
}

function Tile({ label, value, before, note }: { label: string; value: number; before?: number; note: string }) {
  return (
    <div className={styles.tile}>
      <div className={styles.tileLabel}>{label}</div>
      <div className={styles.tileValue}>{pct(value)}</div>
      <Delta now={value} before={before} />
      <div className={styles.tileNote}>{note}</div>
    </div>
  );
}

function Segmented<T>({ label, options, value, onChange, render }: { label: string; options: T[]; value: T; onChange: (v: T) => void; render: (v: T) => string }) {
  return (
    <div className={styles.field} role="group" aria-label={label}>
      <span className={styles.fieldLabel}>{label}</span>
      <div className={styles.segmented}>
        {options.map((o) => (
          <button key={render(o)} type="button" aria-pressed={o === value} className={o === value ? styles.segOn : undefined} onClick={() => onChange(o)}>
            {render(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

function Summary({ o, prev }: { o: Oee; prev: Oee | null }) {
  return (
    <>
      <div className={styles.kpis}>
        <div className={styles.hero}>
          <div className={styles.heroLabel}>OEE (설비 종합 효율)</div>
          <div className={styles.heroValue}>{pct(o.oee)}</div>
          <Delta now={o.oee} before={prev?.oee} />
        </div>
        <div className={styles.equals} aria-hidden>
          =
        </div>
        <Tile label="가동률" value={o.availability} before={prev?.availability} note={`계획 ${hm(o.planned)} 중 ${hm(o.runTime)} 가동`} />
        <div className={styles.times} aria-hidden>
          ×
        </div>
        <Tile label="성능" value={o.performance} before={prev?.performance} note={`사이클 ${o.actualCycle.toFixed(1)}초 (이상 ${o.idealCycle.toFixed(1)}초)`} />
        <div className={styles.times} aria-hidden>
          ×
        </div>
        <Tile label="품질" value={o.quality} before={prev?.quality} note={`${o.processed.toLocaleString()}개 중 오분류 ${o.missorted.toLocaleString()}개`} />
      </div>

      <p className={styles.diagnosis}>
        <span className={styles.diagnosisTag}>🔎 진단</span> {o.diagnosis}
      </p>

      <ul className={styles.notes}>
        <li>
          <b>품질은 셀의 실수만 셉니다.</b> 원래 불량으로 들어온 부품(입고 불량 {pct(o.incomingDefectRate)})을 불량 상자에 넣은 건
          바른 분류예요. 정상품을 버리거나 불량품을 통과시킨 것만 품질 손실입니다.
        </li>
        <li>
          <b>점심 60분은 계획 정지</b>라 가동률 계산에서 뺐어요. 걸림 {Math.round(o.downtime.jam / 60)}분 · 재보정{" "}
          {Math.round(o.downtime.recal / 60)}분만 가동률 손실입니다.
        </li>
        <li>
          <b>성능 손실은 둘로 나눠 봐요.</b> 로봇이 느리게 돈 시간(속도 손실)과 다음 부품을 기다린 시간(부품 대기).
        </li>
      </ul>
    </>
  );
}

export default function Dashboard() {
  const [cfg, setCfg] = useState<ShiftConfig>(DEFAULT);
  const { computing, measuringIdeal, progress, clock, result, resultCfg, summary, previous, previousCfg, error, rerun } = useShiftRun(DEFAULT);
  const changed = !computing && result !== null && !sameCfg(cfg, resultCfg);

  return (
    <section className={styles.board} aria-label="OEE 대시보드">
      <div className={styles.bar}>
        <div className={styles.subject}>
          로봇 분류 셀 <span className={styles.subjectSep}>·</span> 교대 근무 {SHIFT.length / 3600}시간
        </div>
        <div className={styles.controls}>
          <Segmented label="카메라 재보정" options={RECAL_OPTIONS} value={RECAL_OPTIONS.find((o) => o.value === cfg.recalEvery)!} onChange={(o) => setCfg({ ...cfg, recalEvery: o.value })} render={(o) => o.label} />
          <Segmented label="로봇 직선 속도" options={SPEED_OPTIONS} value={cfg.linSpeed} onChange={(v) => setCfg({ ...cfg, linSpeed: v })} render={(v) => `${v}%`} />
          <label className={styles.field}>
            <span className={styles.fieldLabel}>시드</span>
            <input
              className={styles.seed}
              type="number"
              min={1}
              value={cfg.seed}
              onChange={(e) => setCfg({ ...cfg, seed: Math.max(1, Math.floor(Number(e.target.value)) || 1) })}
            />
          </label>
          <button type="button" className={styles.run} onClick={() => rerun(cfg)}>
            ▶ 다시 돌리기{changed ? " (조건 바뀜)" : ""}
          </button>
        </div>
      </div>

      <div className={styles.progress} role="progressbar" aria-label="교대 근무 계산" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <div className={styles.progressFill} style={{ width: `${progress * 100}%` }} />
      </div>
      <p className={styles.status} aria-live="polite">
        {error ?? (measuringIdeal ? "기준(이상) 사이클 재는 중… — 같은 로봇을 직선 100%로 30분 돌려 봐요" : computing ? `근무 ${hm(clock)}째 계산 중…` : result ? "계산 끝 — 조건을 바꿔 다시 돌리면 이전 결과와 비교해요" : "계산 준비 중…")}
      </p>

      {result && resultCfg && (
        <p className={styles.shown}>
          <span className={styles.shownTag}>보이는 결과</span> {cfgText(resultCfg)}
          {previous && previousCfg && <span className={styles.shownPrev}> · ▲▼ 비교 대상: {cfgText(previousCfg)}</span>}
          {changed && <span className={styles.shownWarn}> — 조건을 바꿨어요. ▶ 다시 돌리기를 눌러야 반영돼요</span>}
        </p>
      )}

      {result ? (
        <>
          <Summary o={result} prev={previous} />
          {summary && <Charts o={result} s={summary} />}
        </>
      ) : computing && previous ? (
        // 다시 계산하는 동안 이전 결과를 흐리게 (화면이 출렁이지 않게) — summary 는 아직 이전 결과의 것
        // inert: 흐린 옛 결과는 클릭·키보드·화면 낭독기 모두 건너뜀
        <div className={styles.stale} inert>
          <Summary o={previous} prev={null} />
          {summary && <Charts o={previous} s={summary} />}
        </div>
      ) : (
        <div className={styles.placeholder}>8시간 근무를 계산하고 있어요</div>
      )}
    </section>
  );
}
