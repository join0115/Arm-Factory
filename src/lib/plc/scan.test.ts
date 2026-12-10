import { describe, expect, it } from "vitest";
import { type Coil, type Cond, type Program, and, nc, no, or } from "./ladder";
import { type Bits, EMPTY_MEMORY, type PlcMemory, contactsOf, scan } from "./scan";

const rung = (cond: Cond, coil: Coil) => ({ cond, coil, note: "테스트" });
const out = (addr: Coil["addr"]): Coil => ({ kind: "out", addr });

/** 같은 프로그램을 입력 목록대로 여러 번 스캔 */
function run(p: Program, inputs: Bits[], dt = 0.01, mem: PlcMemory = EMPTY_MEMORY) {
  let m = mem;
  let last = scan(p, {}, m, 0);
  for (const i of inputs) {
    last = scan(p, i, m, dt);
    m = last.memory;
  }
  return last;
}

describe("scan — 접점과 코일", () => {
  it("a접점은 신호 1이면 통하고, b접점은 신호 0이면 통함", () => {
    const p = [rung(no("X0"), out("Y0")), rung(nc("X0"), out("Y1"))];
    expect(scan(p, { X0: true }, EMPTY_MEMORY, 0).memory.bits).toMatchObject({ Y0: true, Y1: false });
    expect(scan(p, { X0: false }, EMPTY_MEMORY, 0).memory.bits).toMatchObject({ Y0: false, Y1: true });
  });

  it("직렬(and)·병렬(or): X0 · (X1 + X2) 진리표 8가지", () => {
    const p = [rung(and(no("X0"), or(no("X1"), no("X2"))), out("Y0"))];
    let firstBad = "";
    for (let k = 0; k < 8; k++) {
      const [a, b, c] = [!!(k & 1), !!(k & 2), !!(k & 4)];
      const y = scan(p, { X0: a, X1: b, X2: c }, EMPTY_MEMORY, 0).memory.bits.Y0;
      if (y !== (a && (b || c))) firstBad ||= `${a}${b}${c}`;
    }
    expect(firstBad).toBe("");
  });

  it("위 줄의 결과를 같은 스캔에서 아래 줄이 바로 씀", () => {
    const p = [rung(no("X0"), out("M0")), rung(no("M0"), out("Y0"))];
    expect(scan(p, { X0: true }, EMPTY_MEMORY, 0).memory.bits.Y0).toBe(true);
  });

  it("입력에 없는 주소는 0, 돌려주는 기억에는 X(입력)가 없음", () => {
    const r = scan([rung(nc("X9"), out("Y0"))], { X0: true }, EMPTY_MEMORY, 0);
    expect(r.memory.bits.Y0).toBe(true);
    expect(Object.keys(r.memory.bits).some((k) => k.startsWith("X"))).toBe(false);
  });
});

describe("scan — 자기유지 · SET/RST", () => {
  // 1줄: (운전 X5 + 자기 M0) · 비상정지 아님 /X4 → M0
  const hold = [rung(and(or(no("X5"), no("M0")), nc("X4")), out("M0"))];

  it("운전 버튼을 한 스캔만 눌러도 계속 운전, 비상정지면 끊기고, 풀어도 저절로 안 살아남", () => {
    expect(run(hold, [{ X5: true }, {}, {}]).memory.bits.M0).toBe(true);
    expect(run(hold, [{ X5: true }, {}, { X4: true }]).memory.bits.M0).toBe(false);
    expect(run(hold, [{ X5: true }, { X4: true }, {}, {}]).memory.bits.M0).toBe(false);
    expect(run(hold, [{ X5: true }, { X4: true }, {}, { X5: true }]).memory.bits.M0).toBe(true);
  });

  it("SET 은 조건이 꺼져도 1 유지, RST 줄이 통하면 0", () => {
    const p = [rung(no("X0"), { kind: "set", addr: "M1" }), rung(no("X1"), { kind: "rst", addr: "M1" })];
    expect(run(p, [{ X0: true }, {}, {}]).memory.bits.M1).toBe(true);
    expect(run(p, [{ X0: true }, {}, { X1: true }]).memory.bits.M1).toBe(false);
    expect(run(p, [{ X0: true }, { X1: true }, {}]).memory.bits.M1).toBe(false);
  });
});

describe("scan — 켜짐 지연 타이머 (TON)", () => {
  const p = [rung(no("X0"), { kind: "ton", addr: "T0", preset: 3 })];

  it("조건이 3초 계속되어야 켜지고, 끊기면 처음부터", () => {
    expect(run(p, [{ X0: true }, { X0: true }], 1).memory.bits.T0).toBe(false);
    expect(run(p, [{ X0: true }, { X0: true }, { X0: true }], 1).memory.bits.T0).toBe(true);
    const cut = run(p, [{ X0: true }, { X0: true }, {}, { X0: true }, { X0: true }], 1);
    expect(cut.memory.bits.T0).toBe(false);
    expect(cut.memory.timers.T0).toBe(2);
  });

  it("한 번에 큰 시간(100초)이 와도 켜지고, 경과 시간은 설정값에서 멈춤", () => {
    const r = run(p, [{ X0: true }], 100);
    expect(r.memory.bits.T0).toBe(true);
    expect(r.memory.timers.T0).toBe(3);
  });
});

describe("그리기용 — 줄마다 통했나, 접점마다 통했나", () => {
  it("contacts 는 contactsOf 순서(왼→오), a접점 = 신호, b접점 = 신호 반대", () => {
    const cond = and(no("X0"), or(nc("X1"), no("X2")));
    expect(contactsOf(cond).map((c) => `${c.kind}${c.addr}`)).toEqual(["noX0", "ncX1", "noX2"]);
    const r = scan([rung(cond, out("Y0"))], { X0: true, X1: true, X2: false }, EMPTY_MEMORY, 0);
    expect(r.rungs[0]).toEqual({ power: false, contacts: [true, false, false] });
  });
});
