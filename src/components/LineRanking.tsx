"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { addLineGame, withNickname } from "@/lib/line/localRecord";
import type { PlantState } from "@/lib/line/plant";
import { type RankRow, ensureGuest, loadRanking, saveGame } from "@/lib/line/ranking";
import { type GameRow, cleanNickname, toGameRow } from "@/lib/line/score";
import { supabaseBackend } from "@/lib/supabase/backend";
import { getSupabase } from "@/lib/supabase/client";
import styles from "./FactoryCards.module.css";
import lineStyles from "./LineCards.module.css";
import { useLineRecord } from "./useLineRecord";

type Status = { tone: "good" | "bad" | "info"; text: string } | null;

const noSubscribe = () => () => {};

/**
 * 🏆 랭킹 카드: 닉네임, 판이 끝나면 자동 저장(한 판에 한 번), 상위 10명.
 * 서버 키가 없으면 브라우저 기록만 (서버 화면도 '연결 없음'으로 그려서 화면 불일치 없음)
 */
export function RankingCard({ p, gameKey }: { p: PlantState; gameKey: number }) {
  const { record, corrupt, update } = useLineRecord();
  const online = useSyncExternalStore(noSubscribe, () => getSupabase() !== null, () => false);
  const backend = useMemo(() => {
    const sb = online ? getSupabase() : null;
    return sb ? supabaseBackend(sb) : null;
  }, [online]);

  const [draft, setDraft] = useState<string | null>(null); // null = 저장된 닉네임을 그대로 보여 줌
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);
  const [uploadedKey, setUploadedKey] = useState(-1); // 랭킹에 올린 판 번호
  const [ranking, setRanking] = useState<RankRow[] | null>(null);
  const [rankError, setRankError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const recordedRef = useRef(-1); // 브라우저 기록·자동 저장을 한 판에 한 번만

  // 상위 10명 불러오기 (처음 + 저장할 때마다)
  useEffect(() => {
    if (!backend) return;
    let alive = true;
    loadRanking(backend).then((r) => {
      if (!alive) return;
      if (r.ok) {
        setRanking(r.rows);
        setRankError(null);
      } else setRankError(r.message);
    });
    return () => {
      alive = false;
    };
  }, [backend, refresh]);

  /** 게스트 로그인·닉네임 → 판 저장 → 랭킹 새로고침 */
  const upload = useCallback(
    async (row: GameRow, nickname: string, key: number) => {
      if (!backend) return;
      setBusy(true);
      setStatus({ tone: "info", text: "랭킹에 올리는 중…" });
      const g = await ensureGuest(backend, nickname);
      const s = g.ok ? await saveGame(backend, row) : g;
      setBusy(false);
      if (!s.ok) {
        setStatus({ tone: "bad", text: s.message });
        return;
      }
      setUploadedKey(key);
      setStatus({ tone: "good", text: `🏆 ${row.score}점을 랭킹에 올렸어요.` });
      setRefresh((k) => k + 1);
    },
    [backend],
  );

  // 판이 끝나는 순간 한 번: 브라우저 기록은 항상, 닉네임이 있으면 서버에도
  const finishedRow = useMemo(() => toGameRow(p), [p]);
  useEffect(() => {
    if (!finishedRow || recordedRef.current === gameKey) return;
    recordedRef.current = gameKey;
    update((r) => addLineGame(r, finishedRow));
    const nick = record.nickname;
    // 서버 저장은 그리기가 끝난 바로 다음 순간에 시작 (그리는 중에 화면 상태를 바꾸지 않게)
    if (nick) queueMicrotask(() => void upload(finishedRow, nick, gameKey));
  }, [finishedRow, gameKey, record.nickname, update, upload]);

  const shown = draft ?? record.nickname ?? "";
  const waiting = online && finishedRow !== null && uploadedKey !== gameKey; // 이번 판이 아직 랭킹에 없음

  const onSave = async (e: FormEvent) => {
    e.preventDefault();
    const nick = cleanNickname(shown);
    if (!nick) {
      setStatus({ tone: "bad", text: "닉네임은 2~12자로 정해 주세요." });
      return;
    }
    update((r) => withNickname(r, nick));
    setDraft(null);
    if (!backend) {
      setStatus({ tone: "good", text: "닉네임을 이 브라우저에 저장했어요." });
      return;
    }
    if (waiting && finishedRow) {
      await upload(finishedRow, nick, gameKey); // 닉네임 없이 끝난 판을 지금 올림
      return;
    }
    setBusy(true);
    const g = await ensureGuest(backend, nick);
    setBusy(false);
    setStatus(g.ok ? { tone: "good", text: "닉네임을 저장했어요. 판이 끝나면 자동으로 랭킹에 올라가요." } : { tone: "bad", text: g.message });
    if (g.ok) setRefresh((k) => k + 1);
  };

  const retry = () => {
    if (finishedRow && record.nickname) void upload(finishedRow, record.nickname, gameKey);
  };

  return (
    <section className={styles.card} aria-label="랭킹">
      <h2 className={styles.title}>🏆 랭킹 (출하 점수)</h2>

      <form className={lineStyles.nickForm} onSubmit={onSave}>
        <label htmlFor="line-nickname" className={styles.factName}>
          닉네임 (2~12자)
        </label>
        <div className={lineStyles.nickRow}>
          <input
            id="line-nickname"
            className={lineStyles.nickInput}
            value={shown}
            onChange={(e) => setDraft(e.target.value)}
            autoComplete="nickname"
            maxLength={24}
            placeholder="예: 원근"
          />
          <button type="submit" className={lineStyles.smallButton} disabled={busy}>
            저장
          </button>
        </div>
      </form>

      <p className={lineStyles.rankStatus} role="status" aria-live="polite">
        {status ? (
          <span className={status.tone === "bad" ? styles.fail : status.tone === "good" ? styles.pass : undefined}>
            {status.tone === "bad" ? "⚠ " : ""}
            {status.text}
          </span>
        ) : waiting && !record.nickname ? (
          "닉네임을 정하면 이번 판이 랭킹에 올라가요."
        ) : null}
      </p>
      {waiting && record.nickname && status?.tone === "bad" && !busy && (
        <button type="button" className={lineStyles.smallButton} onClick={retry}>
          ↻ 다시 시도
        </button>
      )}

      {online ? (
        ranking === null && !rankError ? (
          <p className={styles.tileNote}>랭킹을 불러오는 중…</p>
        ) : rankError ? (
          <p className={styles.fail}>⚠ {rankError}</p>
        ) : ranking && ranking.length === 0 ? (
          <p className={styles.tileNote}>아직 기록이 없어요. 첫 번째로 올려 보세요!</p>
        ) : (
          <ol className={lineStyles.rankList}>
            {ranking!.map((r, i) => (
              <li key={`${i}-${r.nickname}`} className={r.nickname === record.nickname ? lineStyles.rankMine : undefined}>
                <span className={lineStyles.rankNo}>{i + 1}</span>
                <span className={lineStyles.rankName}>{r.nickname}</span>
                <span className={lineStyles.rankScore}>{r.best}점</span>
                <span className={styles.tileNote}>{r.plays}판</span>
              </li>
            ))}
          </ol>
        )
      ) : (
        <p className={styles.tileNote}>서버 연결이 설정되지 않아 이 브라우저에만 기록해요.</p>
      )}

      <p className={styles.legend}>
        내 기록 (이 브라우저): 최고 {record.best}점 · {record.plays}판 · 출하 {record.shipped}개 · 불량함 {record.rejected}개
        {corrupt && " (저장된 기록이 손상돼 새로 시작했어요)"}
      </p>
    </section>
  );
}
