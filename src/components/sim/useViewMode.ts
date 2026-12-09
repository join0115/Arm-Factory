"use client";

import { useCallback, useSyncExternalStore } from "react";
import { VIEW_KEY, type ViewMode, parseViewMode } from "@/lib/sim/viewMode";

/**
 * 3D/2D 보기 선택을 브라우저에 기억 — useLineRecord 와 같은 방식
 * - 서버 화면은 3D(처음 보기), 저장이 막히면 메모리에만 보관, 다른 탭에서 바꾸면 따라감
 */
let memory: string | null = null;
let failed = false;
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === VIEW_KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): ViewMode {
  if (failed) return parseViewMode(memory);
  try {
    return parseViewMode(localStorage.getItem(VIEW_KEY));
  } catch {
    return parseViewMode(memory);
  }
}

export function useViewMode(): [ViewMode, (m: ViewMode) => void] {
  const mode = useSyncExternalStore(subscribe, getSnapshot, () => "3d" as const);
  const set = useCallback((m: ViewMode) => {
    try {
      localStorage.setItem(VIEW_KEY, m);
      failed = false;
    } catch {
      failed = true;
      memory = m;
    }
    for (const l of listeners) l();
  }, []);
  return [mode, set];
}
