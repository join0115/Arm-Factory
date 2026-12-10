"use client";

import { type Cond, type Coil, type Program } from "@/lib/plc/ladder";
import { IO_TABLE } from "@/lib/plc/program";
import { type PlcRun, recentlyOn } from "@/lib/plc/plcRun";
import styles from "./plc.module.css";

const NAME = Object.fromEntries(IO_TABLE.map((p) => [p.addr, p.name]));

/** 접점에 그리기 순서 번호를 붙인 나무 (scan 의 contacts 배열과 같은 순서) */
type Leaf = { kind: "no" | "nc"; addr: string; i: number };
type Group = { kind: "and" | "or"; items: LNode[] };
type LNode = Leaf | Group;
function number(c: Cond, next = { i: 0 }): LNode {
  if (c.kind === "and" || c.kind === "or") return { kind: c.kind, items: c.items.map((x) => number(x, next)) };
  return { kind: c.kind, addr: c.addr, i: next.i++ };
}

function Contact({ kind, addr, on }: { kind: "no" | "nc"; addr: string; on: boolean }) {
  return (
    <span className={`${styles.contact} ${on ? styles.on : ""}`} title={`${kind === "no" ? "a접점" : "b접점"} ${addr} ${NAME[addr] ?? ""} — ${on ? "통함" : "끊김"}`}>
      <span className={styles.sym} aria-hidden>
        {kind === "no" ? "┤ ├" : "┤/├"}
      </span>
      <b>{addr}</b>
      <small>{NAME[addr]}</small>
    </span>
  );
}

function Branch({ node, contacts }: { node: LNode; contacts: boolean[] }) {
  if (!("items" in node)) return <Contact kind={node.kind} addr={node.addr} on={contacts[node.i]} />;
  return (
    <span className={node.kind === "and" ? styles.series : styles.parallel}>
      {node.items.map((n, k) => (
        <Branch key={k} node={n} contacts={contacts} />
      ))}
    </span>
  );
}

function CoilBox({ coil, run, power }: { coil: Coil; run: PlcRun; power: boolean }) {
  const bit = !!run.memory.bits[coil.addr];
  const recent = !bit && recentlyOn(run, coil.addr);
  const label = coil.kind === "out" ? `( ${coil.addr} )` : coil.kind === "ton" ? `[TON ${coil.addr} ${coil.preset}초]` : `[${coil.kind.toUpperCase()} ${coil.addr}]`;
  const elapsed = coil.kind === "ton" ? (run.memory.timers[coil.addr] ?? 0) : 0;
  return (
    <span className={`${styles.coil} ${bit ? styles.on : ""} ${power ? styles.powered : ""}`}>
      <b>{label}</b>
      <small>
        {NAME[coil.addr]} · {bit ? "● 켜짐" : recent ? "◐ 방금 켜짐" : "○ 꺼짐"}
      </small>
      {coil.kind === "ton" && (
        <span className={styles.timer} aria-label={`경과 ${elapsed.toFixed(1)}초`}>
          <span style={{ width: `${(elapsed / coil.preset) * 100}%` }} />
        </span>
      )}
    </span>
  );
}

export default function LadderView({ program, run }: { program: Program; run: PlcRun }) {
  return (
    <ol className={styles.ladder}>
      {program.map((r, n) => {
        const res = run.last?.rungs[n] ?? { power: false, contacts: [] };
        return (
          <li key={n} className={res.power ? styles.rungOn : undefined}>
            <span className={styles.rungNo}>{n + 1}</span>
            <div className={styles.rungBody}>
              <div className={styles.rungLine}>
                <Branch node={number(r.cond)} contacts={res.contacts} />
                <span className={styles.wire} aria-hidden />
                <CoilBox coil={r.coil} run={run} power={res.power} />
              </div>
              <p className={styles.note}>{r.note}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
