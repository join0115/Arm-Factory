"use client";

import type { ArcadeState } from "@/lib/crane/arcade";
import { SORT_PHASES, type CraneRecord, inventory } from "@/lib/crane/display";
import { ATTEMPTS, MAX_SCORE } from "@/lib/crane/game";
import { type DollKind, PRIZES } from "@/lib/crane/prizes";
import styles from "./CraneCards.module.css";

const KINDS: DollKind[] = ["common", "uncommon", "rare"];
const EASE: Record<DollKind, string> = {
  common: "크고 잘 잡혀요",
  uncommon: "조금 작고 덜 잡혀요",
  rare: "작고, 옮기다 잘 미끄러져요",
};

/** 캔버스와 같은 모양·색의 작은 인형 아이콘 */
export function DollIcon({ kind, size = 22 }: { kind: DollKind; size?: number }) {
  const shape = PRIZES[kind].shape;
  const star = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 11.2 : 5;
    return `${12 + r * Math.cos(a)},${12.8 + r * Math.sin(a)}`;
  }).join(" ");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={styles[`doll_${kind}`]}>
      {shape === "circle" && <circle cx="12" cy="12" r="10" />}
      {shape === "square" && <rect x="2" y="2" width="20" height="20" rx="4.5" />}
      {shape === "star" && <polygon points={star} />}
      <circle className={styles.eye} cx="8.4" cy="11.2" r="1.5" />
      <circle className={styles.eye} cx="15.6" cy="11.2" r="1.5" />
    </svg>
  );
}

export function NoticeBar({ notice }: { notice: ArcadeState["notice"] }) {
  return (
    <div className={styles.notice} role="status" aria-live="polite">
      {notice ? (
        <span key={notice.seq} className={`${styles.noticeText} ${styles[notice.tone]}`}>
          {notice.text}
        </span>
      ) : (
        <span className={styles.muted}>인형 위로 집게를 옮기고 집어 보세요. 결과가 여기에 나와요.</span>
      )}
    </div>
  );
}

export function DexCard() {
  return (
    <section className={styles.card} aria-label="인형 도감">
      <h2 className={styles.title}>🧸 인형 도감</h2>
      <ul className={styles.dex}>
        {KINDS.map((k) => {
          const p = PRIZES[k];
          return (
            <li key={k} className={styles.dexRow}>
              <DollIcon kind={k} size={28} />
              <div>
                <div>
                  <b>{p.name}</b> <span className={styles.muted}>{p.rarity}</span>
                </div>
                <div className={styles.small}>{EASE[k]}</div>
              </div>
              <span className={styles.points}>{p.points}점</span>
            </li>
          );
        })}
      </ul>
      <p className={styles.small}>더미에 나오는 비율: 일반 60%, 보통 30%, 희귀 10%</p>
    </section>
  );
}

export function BagCard({
  arcade,
  record,
  onRestart,
}: {
  arcade: ArcadeState;
  record: CraneRecord;
  onRestart: () => void;
}) {
  const { game } = arcade;
  const inv = inventory(game.caught);
  const newBest = game.over && game.score > 0 && game.score >= record.best;
  return (
    <section className={styles.card} aria-label="내가 뽑은 인형">
      <h2 className={styles.title}>🎒 {game.over ? "이번 판 결과" : "내가 뽑은 인형"}</h2>
      <ul className={styles.bag}>
        {KINDS.map((k) => (
          <li key={k} className={styles.bagItem}>
            <DollIcon kind={k} />
            <span>
              {PRIZES[k].name} <b>×{inv.counts[k]}</b>
            </span>
          </li>
        ))}
      </ul>
      {game.over ? (
        <div className={styles.result}>
          <div className={styles.finalScore}>
            {game.score}
            <span className={styles.small}> / {MAX_SCORE}점</span>
          </div>
          <p className={styles.small}>
            {newBest ? "🏆 내 최고 기록이에요! " : `내 최고 기록 ${record.best}점. `}
            {ATTEMPTS}번 중 {game.caught.length}번 뽑았어요.
          </p>
          <button className={styles.restart} onClick={onRestart}>
            ↺ 다시 하기
          </button>
        </div>
      ) : (
        <p className={styles.small}>
          합계 <b>{inv.points}점</b>. 내 최고 기록 {record.best}점, 지금까지 {record.plays}판
        </p>
      )}
    </section>
  );
}

export function SorterCard({ arcade }: { arcade: ArcadeState }) {
  const s = arcade.sorter;
  const now = SORT_PHASES.findIndex((p) => p.id === s.phase);
  const waiting = s.queue.length + arcade.chute.length;
  const target = s.held ?? (s.phase !== "wait" ? s.queue[0] : undefined);
  return (
    <section className={styles.card} aria-label="정리 로봇">
      <h2 className={styles.title}>🦾 정리 로봇</h2>
      <ol className={styles.steps}>
        {SORT_PHASES.map((p, i) => (
          <li key={p.id} className={i === now ? `${styles.step} ${styles.stepNow}` : styles.step} aria-current={i === now ? "step" : undefined}>
            {p.label}
          </li>
        ))}
      </ol>
      <p className={styles.now}>
        <b>{SORT_PHASES[now].label}</b> — {SORT_PHASES[now].desc}
      </p>
      <p className={styles.small}>
        {target ? `${PRIZES[target.kind].name} → ${PRIZES[target.kind].rarity} 칸. ` : ""}
        정리를 기다리는 인형 {waiting}개
      </p>
    </section>
  );
}
