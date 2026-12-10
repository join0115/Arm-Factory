"use client";

import { useEffect, useRef, useState } from "react";
import { type FactoryState } from "@/lib/factory/factory";
import { type Addr } from "@/lib/plc/ladder";
import { FACTORY_PROGRAM, IO_TABLE } from "@/lib/plc/program";
import { type PlcRun, backToFollow, clearForced, enterForce, followTick, forceTick, startFollow, toggleInput } from "@/lib/plc/plcRun";
import sim from "../sim/SimPanel.module.css";
import LadderView from "./LadderView";
import WiringView from "./WiringView";
import styles from "./plc.module.css";

interface Props {
  fs: FactoryState;
  running: boolean;
  setRunning: (r: boolean) => void;
  force: boolean; // 직접 해 보기 중 (공장 운전 버튼을 막는 데도 씀)
  setForce: (f: boolean) => void;
}

const FORCE_INPUTS = IO_TABLE.filter((p) => p.dir === "in" && p.addr !== "X4" && p.addr !== "X5");

/** PLC 탭: 계산은 plcRun.ts(테스트됨), 여기는 시간을 넘기고 그리기만 */
export default function PlcPanel({ fs, running, setRunning, force, setForce }: Props) {
  const [run, setRun] = useState<PlcRun>(() => followTick(startFollow(), fs, 0));
  const [seen, setSeen] = useState(fs.time);
  const wasRunning = useRef(false);

  // 따라 보기: 공장 시간이 흐르면 같은 상태로 한 번 스캔 (렌더 중 상태 맞추기 — React 권장 방식)
  if (!force && fs.time !== seen) {
    setSeen(fs.time);
    setRun(fs.time < seen ? followTick(startFollow(), fs, 0) : followTick(run, fs, fs.time - seen)); // 처음부터 → PLC 도 처음부터
  }

  // 직접 해 보기: 공장은 멈추고, PLC 만 화면 시간으로 계속 스캔 (타이머가 실제 초로 흐름)
  useEffect(() => {
    if (!force) return;
    let raf = 0;
    let last: number | null = null;
    const frame = (now: number) => {
      const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
      last = now;
      if (dt > 0) setRun((r) => forceTick(r, dt));
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [force]);

  const toForce = () => {
    wasRunning.current = running;
    setRunning(false);
    setForce(true);
    setRun(enterForce(run, fs));
  };
  const toFollow = () => {
    setForce(false);
    setSeen(fs.time);
    setRun(followTick(backToFollow(run), fs, 0));
    setRunning(wasRunning.current);
  };
  const press = (a: Addr) => setRun((r) => toggleInput(r, a));

  const bits = run.memory.bits;
  return (
    <div className={sim.stack}>
      <section className={sim.sec} aria-label="PLC 상태">
        <div className={styles.head}>
          <div className={styles.modes} role="group" aria-label="PLC 보기 방식">
            <button type="button" aria-pressed={!force} className={!force ? styles.modeOn : undefined} onClick={() => force && toFollow()}>
              따라 보기
            </button>
            <button type="button" aria-pressed={force} className={force ? styles.modeOn : undefined} onClick={() => !force && toForce()}>
              직접 해 보기
            </button>
          </div>
          <span className={styles.state}>
            <span className={bits.M0 ? styles.runOn : undefined}>{bits.M0 ? "● 운전 중" : "○ 정지"}</span>
            {bits.Y4 && <span className={styles.alarm}>⚠ 알람</span>}
          </span>
        </div>
        <p className={styles.help}>
          {force
            ? "공장을 멈추고 입력을 직접 켜고 꺼 보세요. 래더가 어떻게 반응하는지 바로 보여요."
            : "공장 제어는 그대로 두고, 같은 센서 값을 래더에 넣어 나란히 계산해요(섀도 운전). 래더 출력이 실제 동작과 매 순간 같은지는 테스트로 확인했어요."}
        </p>
      </section>

      {force && (
        <section className={sim.sec} aria-label="입력 직접 켜기">
          <h3>입력 직접 켜고 끄기 (강제 입력)</h3>
          <div className={styles.panelBtns}>
            <button type="button" className={styles.startBtn} onClick={() => press("X5")}>
              ▶ 운전 (X5)
            </button>
            <button type="button" className={`${styles.estop} ${run.forced.X4 ? styles.estopOn : ""}`} aria-pressed={!!run.forced.X4} onClick={() => press("X4")}>
              ⛔ 비상정지 (X4){run.forced.X4 ? " — 눌림" : ""}
            </button>
          </div>
          <div className={styles.inputs}>
            {FORCE_INPUTS.map((p) => (
              <button key={p.addr} type="button" aria-pressed={!!run.forced[p.addr]} className={run.forced[p.addr] ? styles.inOn : undefined} onClick={() => press(p.addr)}>
                {run.forced[p.addr] ? "●" : "○"} {p.addr} {p.name}
              </button>
            ))}
          </div>
          <button type="button" className={styles.clear} onClick={() => setRun((r) => clearForced(r))}>
            입력 모두 끄기
          </button>
          <p className={styles.help}>들어온 순간의 공장 신호가 시작값이에요. 처음부터 해 보려면 &lsquo;입력 모두 끄기&rsquo;를 먼저 누르세요.</p>
          <ol className={styles.tries}>
            <li>
              <b>정상 순서:</b> 모두 끄기 → ▶ 운전 → X3(로봇 대기) 켜기 → X0(부품 도착)·X1(판정 끝) 켜기 → Y1(집기 시작)이 켜짐
            </li>
            <li>
              <b>비상정지:</b> ⛔ 누르면 벨트·로봇 출력이 모두 꺼짐 → 다시 풀어도 그대로, ▶ 운전을 눌러야 재시작
            </li>
            <li>
              <b>센서 고장:</b> 모두 끄기 → ▶ 운전 → X0만 켜고 3초 → 알람(Y4)·운전 정지 → X0 끄고 ▶ 운전으로 리셋
            </li>
          </ol>
        </section>
      )}

      <section className={sim.sec} aria-label="배선도">
        <h3>배선도 — 현장 기기 ↔ PLC 단자</h3>
        <WiringView run={run} />
      </section>

      <section className={sim.sec} aria-label="래더 프로그램">
        <h3>래더 — 위에서 아래로 한 줄씩 계산 (통하는 곳은 초록 ●)</h3>
        <LadderView program={FACTORY_PROGRAM} run={run} />
      </section>
    </div>
  );
}
