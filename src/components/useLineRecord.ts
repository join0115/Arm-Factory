"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { LINE_RECORD_KEY, type LineRecord, parseLineRecord, serializeLineRecord } from "@/lib/line/localRecord";

/**
 * 통합 라인 브라우저 기록 (최고 출하 점수·판 수·닉네임) — useCraneRecord 와 같은 방식
 * - 서버 화면은 빈 기록 → 브라우저에서 저장된 기록으로 다시 그림 (불일치 없음)
 * - 다른 탭에서 바꾸면 'storage' 이벤트로 갱신, 저장이 막히면(사생활 보호 모드 등) 메모리에만 보관
 */
let memoryRaw: string | null = null;
let failed = false;
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === LINE_RECORD_KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): string | null {
  if (failed) return memoryRaw;
  try {
    return localStorage.getItem(LINE_RECORD_KEY);
  } catch {
    return memoryRaw;
  }
}

function write(raw: string) {
  try {
    localStorage.setItem(LINE_RECORD_KEY, raw);
    failed = false;
  } catch {
    failed = true;
    memoryRaw = raw;
  }
  for (const l of listeners) l();
}

export function useLineRecord() {
  const raw = useSyncExternalStore(subscribe, getSnapshot, () => null);
  const { record, corrupt } = useMemo(() => parseLineRecord(raw), [raw]);
  /** 지금 저장된 기록을 바탕으로 바꿔 저장 (판이 끝났을 때, 닉네임을 바꿀 때) */
  const update = useCallback((fn: (r: LineRecord) => LineRecord) => {
    write(serializeLineRecord(fn(parseLineRecord(getSnapshot()).record)));
  }, []);
  return { record, corrupt, update };
}
