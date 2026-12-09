"use client";

import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";
import { nextTab } from "@/lib/sim/viewMode";
import styles from "./SimulatorShell.module.css";
import { useViewMode } from "./useViewMode";

export interface Chip {
  id: string;
  label: ReactNode;
  tone?: "ok" | "ng" | "muted";
}

export interface SimTab {
  id: string;
  label: string;
  content: ReactNode;
}

interface Props {
  chips: Chip[];
  /** 화면 읽기 프로그램용 상태 요약 한 문장 */
  chipsSummary: string;
  view3d: ReactNode;
  view2d: ReactNode;
  /** false: 3D를 쓸 수 없음 (불러오기 실패·WebGL 없음) → 2D만 */
  can3d: boolean;
  inset?: ReactNode;
  hints?: string[];
  tabs: SimTab[];
}

/**
 * 시뮬레이터 공용 틀: 위쪽 상태 칩 · 장면(3D/2D) · 왼쪽 아래 작은 창과 조작 안내 · 오른쪽 탭 패널
 */
export default function SimulatorShell({ chips, chipsSummary, view3d, view2d, can3d, inset, hints, tabs }: Props) {
  const [mode, setMode] = useViewMode();
  const show3d = mode === "3d" && can3d;
  const [tab, setTab] = useState(tabs[0]?.id ?? "");
  const current = tabs.some((t) => t.id === tab) ? tab : (tabs[0]?.id ?? "");
  const base = useId();
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const ids = tabs.map((t) => t.id);
    const next = nextTab(ids, current, e.key);
    if (next === current) return;
    e.preventDefault();
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className={styles.shell}>
      <section className={styles.view}>
        <div className={styles.scene}>{show3d ? view3d : view2d}</div>
        <div className={styles.chips} role="status" aria-label={chipsSummary}>
          {chips.map((c) => (
            <span key={c.id} className={`${styles.chip} ${c.tone ? styles[c.tone] : ""}`} aria-hidden="true">
              {c.label}
            </span>
          ))}
        </div>
        <div className={styles.bottom}>
          {inset && <div className={styles.inset}>{inset}</div>}
          {show3d && hints && hints.length > 0 && (
            <div className={styles.hints}>
              {hints.map((h) => (
                <span key={h}>{h}</span>
              ))}
            </div>
          )}
          <div className={styles.toggle} role="group" aria-label="보기 방식">
            <button
              type="button"
              className={show3d ? styles.on : ""}
              aria-pressed={show3d}
              disabled={!can3d}
              title={can3d ? undefined : "이 브라우저에서는 3D를 쓸 수 없어요"}
              onClick={() => setMode("3d")}
            >
              3D
            </button>
            <button type="button" className={show3d ? "" : styles.on} aria-pressed={!show3d} onClick={() => setMode("2d")}>
              2D
            </button>
          </div>
        </div>
      </section>

      <aside className={styles.panel}>
        <div className={styles.tabs} role="tablist" aria-label="패널" onKeyDown={onTabKey}>
          {tabs.map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${t.id}`}
              aria-controls={`${base}-pane-${t.id}`}
              aria-selected={t.id === current}
              tabIndex={t.id === current ? 0 : -1}
              className={t.id === current ? styles.on : ""}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tabs.map((t) => (
          <div
            key={t.id}
            role="tabpanel"
            id={`${base}-pane-${t.id}`}
            aria-labelledby={`${base}-tab-${t.id}`}
            hidden={t.id !== current}
            className={styles.pane}
          >
            {t.content}
          </div>
        ))}
      </aside>
    </div>
  );
}
