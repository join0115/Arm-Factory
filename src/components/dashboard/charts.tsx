"use client";

import { type FocusEvent, type PointerEvent, type ReactNode, useRef, useState } from "react";
import { defectMix, hourlyBars, niceTicks, timelineSegments, waterfall } from "@/lib/dashboard/chartData";
import { type LossKind, type Oee } from "@/lib/dashboard/oee";
import { type ShiftSummary } from "@/lib/dashboard/runner";
import { type MinuteState } from "@/lib/dashboard/shift";
import styles from "./charts.module.css";

// ── 공통 ────────────────────────────────────────────────

/** 초 → "12분" (10분 미만은 소수 한 자리) */
const mins = (s: number) => (s < 600 ? `${(s / 60).toFixed(1)}분` : `${Math.round(s / 60)}분`);
const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

const STATE: Record<MinuteState, { label: string; cls: string }> = {
  run: { label: "가동", cls: styles.run },
  lunch: { label: "점심 (계획 정지)", cls: styles.lunch },
  jam: { label: "걸림", cls: styles.jam },
  recal: { label: "재보정", cls: styles.recal },
};

const LOSS: Record<LossKind, { label: string; why: string }> = {
  jam: { label: "걸림", why: "부품이 걸려 셀이 멈춘 시간" },
  recal: { label: "재보정", why: "카메라를 다시 맞추느라 멈춘 시간" },
  speed: { label: "속도 손실", why: "로봇 사이클이 이상 사이클보다 느려서 잃은 시간" },
  wait: { label: "부품 대기", why: "로봇이 다음 부품이 오기를 기다린 시간" },
  quality: { label: "품질 손실", why: "잘못 분류한 부품에 쓴 시간" },
};

interface Tip {
  x: number;
  y: number;
  value: string;
  label: string;
}

/** 마우스·키보드로 값 보기 (값이 먼저, 이름은 뒤에) */
function useTip() {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const at = (x: number, y: number, value: string, label: string) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setTip({ x: Math.min(Math.max(x - r.left, 90), r.width - 90), y: y - r.top, value, label });
  };
  const bind = (value: string, label: string) => ({
    tabIndex: 0,
    "aria-label": `${label}: ${value}`,
    onPointerMove: (e: PointerEvent) => at(e.clientX, e.clientY, value, label),
    onPointerLeave: () => setTip(null),
    onFocus: (e: FocusEvent<HTMLElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      at(r.left + r.width / 2, r.top, value, label);
    },
    onBlur: () => setTip(null),
  });
  const view = tip && (
    <div className={styles.tip} style={{ left: tip.x, top: tip.y }} role="status">
      <strong>{tip.value}</strong>
      <span>{tip.label}</span>
    </div>
  );
  return { box, bind, view };
}

function Card({ title, sub, note, table, wide, children }: { title: string; sub?: string; note: ReactNode; table: ReactNode; wide?: boolean; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className={`${styles.card} ${wide ? styles.wide : ""}`}>
      <figcaption className={styles.head}>
        <div>
          <div className={styles.title}>{title}</div>
          {sub && <div className={styles.sub}>{sub}</div>}
        </div>
        <button type="button" className={styles.toggle} aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
          {asTable ? "그래프로 보기" : "표로 보기"}
        </button>
      </figcaption>
      {asTable ? <div className={styles.tableWrap}>{table}</div> : children}
      <p className={styles.note}>{note}</p>
    </figure>
  );
}

function Legend({ items }: { items: { cls: string; label: string }[] }) {
  return (
    <ul className={styles.legend}>
      {items.map((i) => (
        <li key={i.label}>
          <span className={`${styles.swatch} ${i.cls}`} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** 세로 막대용 눈금 (가는 회색 선 + 숫자) */
function Grid({ ticks, top, unit }: { ticks: number[]; top: number; unit: string }) {
  return (
    <div className={styles.grid} aria-hidden>
      {ticks.map((t) => (
        <div key={t} className={styles.gridLine} style={{ bottom: `${(t / top) * 100}%` }}>
          <span>
            {t.toLocaleString()}
            {t === ticks.at(-1) ? unit : ""}
          </span>
        </div>
      ))}
    </div>
  );
}

// ── 1. 시간 흐름 ────────────────────────────────────────

function Timeline({ s }: { s: ShiftSummary }) {
  const segs = timelineSegments(s.minutes);
  const total = s.minutes.length;
  const { box, bind, view } = useTip();
  const stops = (k: MinuteState) => segs.filter((x) => x.state === k);
  const sum = (k: MinuteState) => stops(k).reduce((a, x) => a + x.to - x.from, 0);
  const jams = stops("jam");
  const longest = Math.max(0, ...jams.map((x) => x.to - x.from));
  const hours = Array.from({ length: Math.round(total / 60) + 1 }, (_, h) => h);

  return (
    <Card
      wide
      title="시간 흐름"
      sub="8시간 동안 셀이 무엇을 하고 있었나 (1분 단위)"
      note={
        <>
          걸림 {jams.length}번 (합 {sum("jam")}분, 가장 긴 것 {longest}분), 재보정 {stops("recal").length}번 ({sum("recal")}분). 점심 {sum("lunch")}분은 계획된
          정지라 손실로 치지 않아요.
        </>
      }
      table={
        <table className={styles.table}>
          <thead>
            <tr>
              <th>상태</th>
              <th>시작</th>
              <th>끝</th>
              <th>길이</th>
            </tr>
          </thead>
          <tbody>
            {segs
              .filter((x) => x.state !== "run")
              .map((x) => (
                <tr key={x.from}>
                  <td>{STATE[x.state].label}</td>
                  <td>{clock(x.from)}</td>
                  <td>{clock(x.to)}</td>
                  <td>{x.to - x.from}분</td>
                </tr>
              ))}
          </tbody>
        </table>
      }
    >
      <Legend items={(["run", "lunch", "jam", "recal"] as MinuteState[]).map((k) => ({ cls: STATE[k].cls, label: `${STATE[k].label} ${sum(k)}분` }))} />
      <div className={styles.plot} ref={box}>
        <div className={styles.strip}>
          {segs.map((x) => (
            <div
              key={x.from}
              className={`${styles.seg} ${STATE[x.state].cls}`}
              style={{ left: `${(x.from / total) * 100}%`, width: `${((x.to - x.from) / total) * 100}%` }}
              {...bind(`${x.to - x.from}분`, `${STATE[x.state].label} · ${clock(x.from)}–${clock(x.to)}`)}
            />
          ))}
        </div>
        <div className={styles.hours} aria-hidden>
          {hours.map((h) => (
            <span key={h} style={{ left: `${((h * 60) / total) * 100}%` }}>
              {h}시간
            </span>
          ))}
        </div>
        {view}
      </div>
    </Card>
  );
}

// ── 2. 손실 폭포 ────────────────────────────────────────

function Waterfall({ o }: { o: Oee }) {
  const steps = waterfall(o);
  const { box, bind, view } = useTip();
  const ticks = niceTicks(o.shift / 60, 4);
  const top = ticks.at(-1)! * 60;
  // 손실 막대는 남은 시간 위에 떠 있음: [남은 − 손실, 남은]
  const bars: ((typeof steps)[number] & { from: number; to: number })[] = [];
  let level = o.shift;
  for (const st of steps) {
    if (st.kind === "loss") {
      bars.push({ ...st, from: level - st.seconds, to: level });
      level -= st.seconds;
    } else bars.push({ ...st, from: 0, to: st.seconds });
  }
  const cls = (st: (typeof bars)[number]) => (st.kind === "loss" ? (st.label.startsWith("점심") ? styles.lunch : styles.loss) : styles.value);
  const value = steps.at(-1)!.seconds;

  return (
    <Card
      title="손실 폭포"
      sub="근무 시간에서 손실을 하나씩 빼면 남는 '가치 있는 시간'"
      note={
        <>
          가치 있는 시간 {mins(value)} ÷ 계획 시간 {mins(o.planned)} = <b>OEE {((value / o.planned) * 100).toFixed(1)}%</b> — OEE는 계획 시간 중 좋은 제품을 이상
          속도로 만든 시간의 비율이에요.
        </>
      }
      table={
        <table className={styles.table}>
          <thead>
            <tr>
              <th>항목</th>
              <th>시간</th>
              <th>남은 시간</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.label}>
                <td>{b.label}</td>
                <td>
                  {b.kind === "loss" ? "−" : ""}
                  {mins(b.seconds)}
                </td>
                <td>{mins(b.kind === "loss" ? b.from : b.to)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <div className={styles.plot} ref={box}>
        <div className={styles.columns}>
          <Grid ticks={ticks} top={top / 60} unit="분" />
          {bars.map((b) => (
            <div key={b.label} className={styles.col}>
              <div className={styles.colArea}>
                <div
                  className={`${styles.bar} ${cls(b)} ${b.kind === "loss" ? styles.floating : ""}`}
                  style={{ bottom: `${(b.from / top) * 100}%`, height: `max(2px, ${((b.to - b.from) / top) * 100}%)` }}
                  {...bind(`${b.kind === "loss" ? "−" : ""}${mins(b.seconds)}`, b.kind === "loss" ? b.label : b.label === "근무" ? "근무 시간" : "가치 있는 시간 (이상 사이클 × 바른 분류 수)")}
                >
                  <span className={styles.cap}>
                    {b.kind === "loss" ? "−" : ""}
                    {Math.round(b.seconds / 60)}
                  </span>
                </div>
              </div>
              <div className={styles.colLabel}>{b.label.replace(" (계획 정지)", "")}</div>
            </div>
          ))}
        </div>
        {view}
      </div>
    </Card>
  );
}

// ── 3. 손실 원인 순위 ────────────────────────────────────

function LossRank({ o }: { o: Oee }) {
  const { box, bind, view } = useTip();
  const max = o.losses[0]?.seconds || 1;
  const all = o.losses.reduce((a, l) => a + l.seconds, 0);
  const first = o.losses[0];

  return (
    <Card
      title="손실 원인 순위"
      sub="계획 시간 중 잃은 시간, 큰 순"
      note={
        <>
          1위 <b>{LOSS[first.kind].label}</b>가 전체 손실 {mins(all)}의 {Math.round((first.seconds / Math.max(1, all)) * 100)}%예요. 개선은 맨 위부터.
        </>
      }
      table={
        <table className={styles.table}>
          <thead>
            <tr>
              <th>순위</th>
              <th>원인</th>
              <th>잃은 시간</th>
              <th>뜻</th>
            </tr>
          </thead>
          <tbody>
            {o.losses.map((l, i) => (
              <tr key={l.kind}>
                <td>{i + 1}</td>
                <td>{LOSS[l.kind].label}</td>
                <td>{mins(l.seconds)}</td>
                <td>{LOSS[l.kind].why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <div className={styles.plot} ref={box}>
        <ol className={styles.rank}>
          {o.losses.map((l) => (
            <li key={l.kind}>
              <span className={styles.rankLabel}>{LOSS[l.kind].label}</span>
              <span className={styles.rankTrack}>
                <span className={`${styles.hbar} ${styles.loss}`} style={{ width: `max(2px, ${(l.seconds / max) * 100}%)` }} {...bind(mins(l.seconds), `${LOSS[l.kind].label} — ${LOSS[l.kind].why}`)} />
                <span className={styles.rankValue}>{mins(l.seconds)}</span>
              </span>
            </li>
          ))}
        </ol>
        {view}
      </div>
    </Card>
  );
}

// ── 4. 시간대별 생산량 ───────────────────────────────────

function Hourly({ s }: { s: ShiftSummary }) {
  const bars = hourlyBars(s);
  const { box, bind, view } = useTip();
  const ticks = niceTicks(Math.max(...bars.map((b) => b.good + b.missorted)), 4);
  const top = ticks.at(-1)!;
  const lunchHour = Math.floor((s.stops.find((x) => x.kind === "lunch")?.start ?? -1) / 3600);
  const worst = bars.reduce((a, b) => (b.missorted > a.missorted ? b : a), bars[0]);
  const fewest = bars.filter((b) => b.hour !== lunchHour).reduce((a, b) => (b.good + b.missorted < a.good + a.missorted ? b : a), bars[0]);

  return (
    <Card
      title="시간대별 생산량"
      sub="한 시간마다 처리한 부품 (바른 분류 / 오분류)"
      note={
        <>
          {lunchHour >= 0 && (
            <>
              {lunchHour + 1}시간째는 점심{bars[lunchHour] && bars[lunchHour].good + bars[lunchHour].missorted === 0 ? "이라 비어 있어요" : "으로 줄었어요"}.{" "}
            </>
          )}
          점심 빼고 가장 적은 때는 {fewest.hour + 1}시간째({(fewest.good + fewest.missorted).toLocaleString()}개)
          {worst.missorted > 0 && (
            <>
              , 오분류는 {worst.hour + 1}시간째가 가장 많아요({worst.missorted}개)
            </>
          )}
          .
        </>
      }
      table={
        <table className={styles.table}>
          <thead>
            <tr>
              <th>시간</th>
              <th>바른 분류</th>
              <th>오분류</th>
              <th>합</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.hour}>
                <td>{b.hour + 1}시간째</td>
                <td>{b.good.toLocaleString()}</td>
                <td>{b.missorted.toLocaleString()}</td>
                <td>{(b.good + b.missorted).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <Legend
        items={[
          { cls: styles.value, label: "바른 분류" },
          { cls: styles.loss, label: "오분류" },
        ]}
      />
      <div className={styles.plot} ref={box}>
        <div className={styles.columns}>
          <Grid ticks={ticks} top={top} unit="개" />
          {bars.map((b) => (
            <div key={b.hour} className={styles.col}>
              <div className={styles.colArea} {...bind(`${(b.good + b.missorted).toLocaleString()}개 (오분류 ${b.missorted})`, `${b.hour + 1}시간째 · 바른 분류 ${b.good.toLocaleString()}`)}>
                <div className={`${styles.bar} ${styles.value} ${styles.square}`} style={{ bottom: 0, height: `${(b.good / top) * 100}%` }} />
                {b.missorted > 0 && (
                  <div
                    className={`${styles.bar} ${styles.loss}`}
                    style={{ bottom: `calc(${(b.good / top) * 100}% + 2px)`, height: `max(2px, ${(b.missorted / top) * 100}%)` }}
                  />
                )}
              </div>
              <div className={styles.colLabel}>{b.hour + 1}시간째</div>
            </div>
          ))}
        </div>
        {view}
      </div>
    </Card>
  );
}

// ── 5. 입고 불량 종류 (작은 표) ───────────────────────────

function Defects({ s, o }: { s: ShiftSummary; o: Oee }) {
  const mix = defectMix(s);
  const all = mix.reduce((a, m) => a + m.count, 0);
  const name = { chipped: "깨짐", color: "색 불량" };
  return (
    <figure className={styles.card}>
      <figcaption className={styles.head}>
        <div>
          <div className={styles.title}>입고 불량</div>
          <div className={styles.sub}>들어온 부품 자체의 불량 (셀의 실수 아님)</div>
        </div>
      </figcaption>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>종류</th>
            <th>개수</th>
            <th>비율</th>
          </tr>
        </thead>
        <tbody>
          {mix.map((m) => (
            <tr key={m.kind}>
              <td>{name[m.kind]}</td>
              <td>{m.count.toLocaleString()}</td>
              <td>{all ? Math.round((m.count / all) * 100) : 0}%</td>
            </tr>
          ))}
          <tr className={styles.total}>
            <td>합</td>
            <td>{all.toLocaleString()}</td>
            <td>처리의 {(o.incomingDefectRate * 100).toFixed(1)}%</td>
          </tr>
        </tbody>
      </table>
      <p className={styles.note}>셀은 이것들을 불량 상자로 골라내는 일을 해요. 입고 불량률을 낮추는 건 앞 공정(공급처)의 몫이에요.</p>
    </figure>
  );
}

export default function Charts({ o, s }: { o: Oee; s: ShiftSummary }) {
  return (
    <div className={styles.charts}>
      <Timeline s={s} />
      <Waterfall o={o} />
      <LossRank o={o} />
      <Hourly s={s} />
      <Defects s={s} o={o} />
    </div>
  );
}
