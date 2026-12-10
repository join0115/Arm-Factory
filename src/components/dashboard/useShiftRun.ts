"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type Oee } from "@/lib/dashboard/oee";
import { type RunMessage, type RunRequest, type ShiftSummary } from "@/lib/dashboard/runner";
import { type ShiftConfig } from "@/lib/dashboard/stops";

interface View {
  id: number; // 마지막으로 요청한 번호 — 이 번호의 메시지만 받음 (옛 계산은 무시)
  computing: boolean;
  measuringIdeal: boolean;
  progress: number;
  clock: number;
  result: Oee | null;
  resultCfg: ShiftConfig | null; // 결과를 낸 조건
  summary: ShiftSummary | null;
  previous: Oee | null;
  previousCfg: ShiftConfig | null;
  error: string | null;
}

const START: View = { id: 0, computing: false, measuringIdeal: false, progress: 0, clock: 0, result: null, resultCfg: null, summary: null, previous: null, previousCfg: null, error: null };

/** 교대 근무 계산을 작업 공간(Web Worker)에 맡기고, 진행 상황과 결과를 받음 */
export function useShiftRun(initial: ShiftConfig) {
  const [view, setView] = useState<View>(START);
  const worker = useRef<Worker | null>(null);
  const lastId = useRef(0);
  const lastCfg = useRef<ShiftConfig | null>(null); // 마지막으로 요청한 조건 (그 결과만 받으니 결과의 조건과 같음)

  const rerun = useCallback((cfg: ShiftConfig) => {
    const id = ++lastId.current;
    lastCfg.current = cfg;
    // 직전 결과는 비교용으로 남김 (계산 중이던 것은 결과가 없으니 그 전 것을 유지)
    setView((v) => ({ ...v, id, computing: true, measuringIdeal: false, progress: 0, clock: 0, result: null, previous: v.result ?? v.previous, previousCfg: v.result ? v.resultCfg : v.previousCfg, error: null }));
    worker.current?.postMessage({ id, cfg } satisfies RunRequest);
  }, []);

  useEffect(() => {
    const w = new Worker(new URL("./shift.worker.ts", import.meta.url));
    worker.current = w;
    w.onmessage = (e: MessageEvent<RunMessage>) => {
      const m = e.data;
      if (m.id !== lastId.current) return;
      if (m.type === "progress") setView((v) => ({ ...v, progress: m.progress, clock: m.clock, measuringIdeal: m.measuringIdeal }));
      else setView((v) => ({ ...v, computing: false, measuringIdeal: false, progress: 1, result: m.result, resultCfg: lastCfg.current, summary: m.summary }));
    };
    w.onerror = () => setView((v) => ({ ...v, computing: false, error: "계산 작업 공간을 시작하지 못했어요. 새로고침해 주세요." }));
    // 처음 열면 기본 조건으로 바로 계산
    const id = ++lastId.current;
    lastCfg.current = initial;
    setView((v) => ({ ...v, id, computing: true }));
    w.postMessage({ id, cfg: initial } satisfies RunRequest);
    return () => {
      w.terminate();
      worker.current = null;
    };
    // 작업 공간은 화면이 처음 뜰 때 한 번만 만듦
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { ...view, rerun };
}
