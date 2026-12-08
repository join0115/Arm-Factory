"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ArmConfig, Joints } from "@/lib/robotics/kinematics";
import {
  type Compiled,
  type Gripper,
  type MotionLimits,
  type PlayState,
  type TeachPoint,
  advance,
  compileProgram,
  describeFailure,
  poseAt,
} from "@/lib/robotics/program";

export type PlayStatus = "idle" | "playing" | "paused";

export interface PlaybackFrame {
  q: Joints;
  qd: Joints;
  gripper: Gripper;
  t: number; // 재생 시간 (s) — 일시정지 동안은 흐르지 않음, 새로 재생하면 0부터
}

interface Options {
  arm: ArmConfig;
  limits: MotionLimits;
  points: TeachPoint[];
  loop: boolean;
  getStart: () => Joints; // 재생을 시작할 때의 팔 자세
  onFrame: (f: PlaybackFrame) => void; // 매 화면마다 자세 전달
}

/** 탭을 옮겼다 돌아오면 한 장면 간격이 몇 초가 될 수 있다 → 팔이 순간이동하지 않게 상한 */
const MAX_DT = 0.1;

/**
 * 티칭 프로그램 재생. 계산은 program.ts(테스트됨), 여기는 시간을 흘려보내는 일만 한다.
 * - ▶ play: 처음이면 전체를 미리 검사하고 시작, 일시정지 중이면 이어서
 * - ⏭ step: 다음 포인트까지 가서 멈춤 (처음이면 현재 위치 → P1)
 * - ⏸ pause / ⏹ stop: 팔은 그 자리에 머묾
 */
export function usePlayback({ arm, limits, points, loop, getStart, onFrame }: Options) {
  const [status, setStatus] = useState<PlayStatus>("idle");
  const [active, setActive] = useState<number | null>(null);
  const [error, setError] = useState<{ index: number; text: string } | null>(null);

  const progRef = useRef<Compiled | null>(null);
  const stateRef = useRef<PlayState>({ seg: 0, t: 0 });
  const stepModeRef = useRef(false);
  const loopRef = useRef(loop);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);
  const onFrameRef = useRef(onFrame);
  useEffect(() => {
    onFrameRef.current = onFrame;
    loopRef.current = loop;
  }, [onFrame, loop]);

  const cancel = () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    lastRef.current = null;
  };
  useEffect(() => cancel, []);

  const run = useCallback(() => {
    const frame = (now: number) => {
      const prog = progRef.current;
      if (!prog) return;
      const dt = lastRef.current === null ? 0 : Math.min(MAX_DT, (now - lastRef.current) / 1000);
      lastRef.current = now;
      elapsedRef.current += dt;
      const r = advance(prog, stateRef.current, dt, { loop: loopRef.current, stepMode: stepModeRef.current });
      stateRef.current = r.state;
      const p = poseAt(prog, r.state);
      onFrameRef.current({ q: p.q, qd: p.qd, gripper: p.gripper, t: elapsedRef.current });
      setActive(p.target);
      if (r.done) {
        rafRef.current = null;
        lastRef.current = null;
        progRef.current = null;
        setStatus("idle");
        setActive(null);
        return;
      }
      if (stepModeRef.current && r.arrived) {
        rafRef.current = null;
        lastRef.current = null;
        setStatus("paused");
        return;
      }
      rafRef.current = requestAnimationFrame(frame);
    };
    rafRef.current = requestAnimationFrame(frame);
  }, []);

  /** 처음부터: 전체 미리 검사 → 성공하면 true */
  const prepare = useCallback((): boolean => {
    const r = compileProgram(arm, getStart(), points, limits, loop);
    if (!r.ok) {
      setError({ index: r.index, text: describeFailure(r, points) });
      return false;
    }
    if (r.program.segments.length === 0) return false;
    setError(null);
    progRef.current = r.program;
    stateRef.current = { seg: 0, t: 0 };
    elapsedRef.current = 0;
    return true;
  }, [arm, getStart, points, limits, loop]);

  const start = useCallback(
    (stepMode: boolean) => {
      if (status === "playing") return;
      if (status === "idle" && !prepare()) return;
      stepModeRef.current = stepMode;
      setStatus("playing");
      run();
    },
    [status, prepare, run],
  );

  const play = useCallback(() => start(false), [start]);
  const step = useCallback(() => start(true), [start]);

  const pause = useCallback(() => {
    cancel();
    setStatus((s) => (s === "playing" ? "paused" : s));
  }, []);

  const stop = useCallback(() => {
    cancel();
    progRef.current = null;
    setStatus("idle");
    setActive(null);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { status, active, error, play, step, pause, stop, clearError };
}
