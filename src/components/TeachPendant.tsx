"use client";

import { type TeachPoint, movePoint } from "@/lib/robotics/program";
import type { PlayStatus } from "./usePlayback";
import type { StorageNotice } from "./useTeachProgram";
import styles from "./TeachPendant.module.css";

const SPEEDS = [10, 25, 50, 75, 100];

interface Props {
  points: TeachPoint[];
  onChange: (next: TeachPoint[]) => void;
  onSaveCurrent: () => void;
  notice: StorageNotice;
  playback: {
    status: PlayStatus;
    active: number | null; // 지금 향하는 포인트
    error: { index: number; text: string } | null; // 재생 전 검사에서 막힌 포인트
    loop: boolean;
    onPlay: () => void;
    onPause: () => void;
    onStep: () => void;
    onStop: () => void;
    onToggleLoop: () => void;
  };
}

/**
 * 티칭 펜던트 — 저장한 위치를 '로봇 프로그램 줄'처럼 보여준다.
 * 한 줄 = 한 동작: P1 으로 [PTP/LIN] 방식, [속도 %] 로 가서, 도착하면 그리퍼 [열림/닫힘]
 */
export default function TeachPendant({ points, onChange, onSaveCurrent, notice, playback: pb }: Props) {
  const locked = pb.status !== "idle"; // 재생·일시정지 중에는 편집 잠금 (미리 계산한 경로가 달라지지 않게)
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
              <li
                key={p.id}
                className={pb.error?.index === i ? styles.lineError : pb.active === i ? styles.lineActive : styles.line}
                aria-current={pb.active === i ? "step" : undefined}
              >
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

      {pb.error && (
        <p className={styles.error} role="alert">
          ⛔ {pb.error.text}
        </p>
      )}

      {points.length > 0 && (
        <div className={styles.transport} role="group" aria-label="재생 조작">
          {pb.status === "playing" ? (
            <button className={styles.primary} onClick={pb.onPause}>
              ⏸ 일시정지
            </button>
          ) : (
            <button className={styles.primary} onClick={pb.onPlay}>
              ▶ {pb.status === "paused" ? "이어서" : "재생"}
            </button>
          )}
          <button onClick={pb.onStep} disabled={pb.status === "playing"} title="다음 포인트까지 가서 멈춤">
            ⏭ 한 단계
          </button>
          <button onClick={pb.onStop} disabled={pb.status === "idle"} title="재생을 끝내고 편집으로 (팔은 그 자리에)">
            ⏹ 정지
          </button>
          <button
            className={pb.loop ? styles.toggleOn : undefined}
            onClick={pb.onToggleLoop}
            disabled={locked}
            aria-pressed={pb.loop}
            title="마지막 포인트 다음 P1부터 계속"
          >
            🔁 반복
          </button>
        </div>
      )}
    </div>
  );
}
