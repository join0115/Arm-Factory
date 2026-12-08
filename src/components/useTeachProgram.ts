"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { STORAGE_KEY, type TeachPoint, parseProgram, serializeProgram } from "@/lib/robotics/program";

/** 저장 상태 안내: 깨진 데이터를 읽었거나, 브라우저가 저장을 막았을 때 */
export type StorageNotice = null | "corrupt" | "unavailable";

/**
 * 브라우저 저장소(localStorage)를 React 바깥의 데이터로 보고 useSyncExternalStore 로 읽는다.
 * - 서버 화면은 빈 목록(getServerSnapshot = null) → 브라우저에서 저장된 목록으로 React 가 다시 그림 (불일치 없음)
 * - 다른 탭에서 바꾸면 'storage' 이벤트로 이 탭도 갱신
 * - 저장이 막히면(비공개 모드·용량 초과) 메모리에만 보관하고 안내 — 화면은 그대로 동작
 */
const FAILED = "\u0000"; // 스냅샷 앞에 붙여 '저장 실패, 메모리 보관 중'을 표시
let memoryRaw: string | null = null; // 저장 실패 시의 내용
let failed = false;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): string | null {
  if (failed) return FAILED + (memoryRaw ?? "");
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return FAILED;
  }
}

const getServerSnapshot = () => null;

function write(raw: string) {
  try {
    localStorage.setItem(STORAGE_KEY, raw);
    failed = false;
    memoryRaw = null;
  } catch {
    failed = true;
    memoryRaw = raw;
  }
  emit();
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function useTeachProgram() {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const { points, notice } = useMemo((): { points: TeachPoint[]; notice: StorageNotice } => {
    const unavailable = snap !== null && snap.startsWith(FAILED);
    const raw = unavailable ? snap.slice(1) || null : snap;
    const r = parseProgram(raw);
    if (!r.ok) return { points: [], notice: "corrupt" }; // 깨진 내용은 지우지 않음 — 새로 저장할 때 덮어씀
    return { points: r.points, notice: unavailable ? "unavailable" : null };
  }, [snap]);

  const commit = useCallback((next: TeachPoint[]) => write(serializeProgram(next)), []);

  return { points, commit, notice, newId };
}
