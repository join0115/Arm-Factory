"use client";

import { type TeachPoint, movePoint } from "@/lib/robotics/program";
import type { StorageNotice } from "./useTeachProgram";
import styles from "./TeachPendant.module.css";

const SPEEDS = [10, 25, 50, 75, 100];

interface Props {
  points: TeachPoint[];
  onChange: (next: TeachPoint[]) => void;
  onSaveCurrent: () => void;
  notice: StorageNotice;
  locked?: boolean; // 재생 중에는 편집 잠금
}

/**
 * 티칭 펜던트 — 저장한 위치를 '로봇 프로그램 줄'처럼 보여준다.
 * 한 줄 = 한 동작: P1 으로 [PTP/LIN] 방식, [속도 %] 로 가서, 도착하면 그리퍼 [열림/닫힘]
 */
export default function TeachPendant({ points, onChange, onSaveCurrent, notice, locked = false }: Props) {
  const update = (i: number, patch: Partial<TeachPoint>) =>
    onChange(points.map((p, k) => (k === i ? { ...p, ...patch } : p)));

  return (
    <div className={styles.pendant}>
      <button className={styles.save} onClick={onSaveCurrent} disabled={locked}>
        📍 현재 위치 저장
      </button>

      {notice === "corrupt" && (
        <p className={styles.notice} role="alert">
          저장된 프로그램을 읽을 수 없어 빈 목록으로 시작했어요. 새로 저장하면 덮어써요.
        </p>
      )}
      {notice === "unavailable" && (
        <p className={styles.notice} role="alert">
          이 브라우저는 저장을 막고 있어요 (비공개 모드 등). 새로고침하면 목록이 사라져요.
        </p>
      )}

      {points.length === 0 ? (
        <p className={styles.empty}>
          팔을 원하는 자세로 옮긴 뒤 ‘현재 위치 저장’을 누르세요. 저장한 순서대로 재생돼요.
        </p>
      ) : (
        <ol className={styles.program} aria-label="티칭 프로그램">
          {points.map((p, i) => {
            const name = `P${i + 1}`;
            return (
              <li key={p.id} className={styles.line}>
                <span className={styles.name}>{name}</span>

                <button
                  className={p.motion === "LIN" ? styles.motionLin : styles.motion}
                  onClick={() => update(i, { motion: p.motion === "PTP" ? "LIN" : "PTP" })}
                  disabled={locked}
                  aria-label={`${name} 이동 방식 ${p.motion === "PTP" ? "관절 이동(PTP)" : "직선 이동(LIN)"}, 누르면 바꿈`}
                  title={p.motion === "PTP" ? "관절 이동: 빠르고 끝점은 곡선" : "직선 이동: 그리퍼가 직선으로"}
                >
                  {p.motion}
                </button>

                <select
                  className={styles.speed}
                  value={p.speed}
                  onChange={(e) => update(i, { speed: Number(e.target.value) })}
                  disabled={locked}
                  aria-label={`${name} 속도`}
                >
                  {(SPEEDS.includes(p.speed) ? SPEEDS : [...SPEEDS, p.speed].sort((a, b) => a - b)).map((s) => (
                    <option key={s} value={s}>
                      {s}%
                    </option>
                  ))}
                </select>

                <button
                  className={p.gripper === "closed" ? styles.gripClosed : styles.grip}
                  onClick={() => update(i, { gripper: p.gripper === "open" ? "closed" : "open" })}
                  disabled={locked}
                  aria-label={`${name} 도착 후 그리퍼 ${p.gripper === "open" ? "열림" : "닫힘"}, 누르면 바꿈`}
                >
                  {p.gripper === "open" ? "열림" : "닫힘"}
                </button>

                <span className={styles.tools}>
                  <button
                    onClick={() => onChange(movePoint(points, i, -1))}
                    disabled={locked || i === 0}
                    aria-label={`${name} 위로`}
                  >
                    ↑
                  </button>
                  <button
                    onClick={() => onChange(movePoint(points, i, 1))}
                    disabled={locked || i === points.length - 1}
                    aria-label={`${name} 아래로`}
                  >
                    ↓
                  </button>
                  <button
                    onClick={() => onChange(points.filter((_, k) => k !== i))}
                    disabled={locked}
                    aria-label={`${name} 삭제`}
                  >
                    ✕
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
