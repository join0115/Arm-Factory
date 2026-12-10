"use client";

import { IO_TABLE } from "@/lib/plc/program";
import { type PlcRun, recentlyOn } from "@/lib/plc/plcRun";
import styles from "./plc.module.css";

/** 배선도: 현장 기기 → 입력 단자(X) → PLC → 출력 단자(Y) → 현장 기기. 켜진 신호선은 굵고 밝게 + ● */
export default function WiringView({ run }: { run: PlcRun }) {
  const ins = IO_TABLE.filter((p) => p.dir === "in");
  const outs = IO_TABLE.filter((p) => p.dir === "out");
  const on = (a: string) => (a.startsWith("X") ? !!run.inputs[a] : !!run.memory.bits[a]);
  return (
    <div className={styles.wiring} role="img" aria-label={`배선도. 켜진 입력: ${ins.filter((p) => on(p.addr)).map((p) => p.addr).join(", ") || "없음"}. 켜진 출력: ${outs.filter((p) => on(p.addr)).map((p) => p.addr).join(", ") || "없음"}`}>
      <ul className={styles.side}>
        {ins.map((p) => (
          <li key={p.addr} className={on(p.addr) ? styles.on : undefined}>
            <span className={styles.device}>{p.device}</span>
            <span className={styles.line} />
            <span className={styles.term}>
              {on(p.addr) ? "●" : "○"} {p.addr}
            </span>
          </li>
        ))}
      </ul>
      <div className={styles.cpu}>
        <b>PLC</b>
        <small>스캔 {run.scans.toLocaleString()}회</small>
      </div>
      <ul className={`${styles.side} ${styles.right}`}>
        {outs.map((p) => {
          // 지금 켜짐 = ●, 한 스캔짜리 펄스가 방금 켜졌다 꺼짐 = ◐ (지금 상태와 구분)
          const lit = on(p.addr);
          const recent = !lit && recentlyOn(run, p.addr);
          return (
            <li key={p.addr} className={lit ? styles.on : recent ? styles.recent : undefined}>
              <span className={styles.term}>
                {p.addr} {lit ? "●" : recent ? "◐" : "○"}
              </span>
              <span className={styles.line} />
              <span className={styles.device}>{p.device === "로봇 컨트롤러" ? p.name : p.device}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
