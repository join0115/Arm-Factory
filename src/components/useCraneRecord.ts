"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { CRANE_RECORD_KEY, type CraneRecord, parseRecord, serializeRecord } from "@/lib/crane/display";

/**
 * 인형뽑기 브라우저 기록 (최고 점수·판 수·모은 인형) — useTeachProgram 과 같은 방식
 * - 서버 화면은 빈 기록 → 브라우저에서 저장된 기록으로 다시 그림 (불일치 없음)
 * - 다른 탭에서 바꾸면 'storage' 이벤트로 갱신, 저장이 막히면 메모리에만 보관
 */
let memoryRaw: string | null = null;
let failed = false;
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === CRANE_RECORD_KEY) cb();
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
    return localStorage.getItem(CRANE_RECORD_KEY);
  } catch {
    return memoryRaw;
  }
}

function write(raw: string) {
  try {
    localStorage.setItem(CRANE_RECORD_KEY, raw);
    failed = false;
  } catch {
    failed = true;
    memoryRaw = raw;
  }
  for (const l of listeners) l();
}

export function useCraneRecord() {
  const raw = useSyncExternalStore(subscribe, getSnapshot, () => null);
  const { record, corrupt } = useMemo(() => parseRecord(raw), [raw]);
  /** 지금 저장된 기록을 바탕으로 바꿔 저장 (판이 끝났을 때) */
  const update = useCallback((fn: (r: CraneRecord) => CraneRecord) => {
    write(serializeRecord(fn(parseRecord(getSnapshot()).record)));
  }, []);
  return { record, corrupt, update };
}
