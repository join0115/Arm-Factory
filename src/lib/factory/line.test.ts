import { describe, expect, it } from "vitest";
import { DEFAULT_LINE, type LineState, createLine, generatePart, partAtSensor, pickAtSensor, stepLine } from "./line";

const cfg = DEFAULT_LINE;

/** dt 간격으로 seconds 동안 진행 */
function run(state: LineState, seconds: number, dt = 1 / 60): LineState {
  let s = state;
  for (let t = 0; t < seconds; t += dt) s = stepLine(s, dt, cfg);
  return s;
}

describe("컨베이어 — 센서에서 멈춤", () => {
  it("첫 부품이 센서 위치에 정확히 멈추고, 벨트는 정지 상태", () => {
    const s = run(createLine(1), 30);
    const p = partAtSensor(s, cfg);
    expect(p).not.toBeNull();
    expect(p!.x).toBe(cfg.sensorX);
    expect(s.moving).toBe(false);
  });

  it("시간 간격이 아주 커도 센서를 지나치지 않음", () => {
    let s = stepLine(createLine(1), 0.01, cfg); // 첫 부품 투입
    s = stepLine(s, 100, cfg);
    expect(Math.min(...s.parts.map((p) => p.x))).toBe(cfg.sensorX);
  });

  it("멈춰 있는 동안 다른 부품도 움직이지 않음 (벨트는 한 덩어리)", () => {
    const s1 = run(createLine(2), 60);
    const s2 = run(s1, 10);
    expect(s2.parts.slice(0, s1.parts.length).map((p) => p.x)).toEqual(s1.parts.map((p) => p.x));
  });

  it("오래 집지 않아도 부품끼리 간격 이상 떨어져 있고, 투입구 밖으로 넘치지 않음", () => {
    const s = run(createLine(3), 300);
    const xs = s.parts.map((p) => p.x).sort((a, b) => a - b);
    expect(xs.length).toBeGreaterThan(1);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(cfg.gap - 1e-9);
    expect(Math.max(...xs)).toBeLessThanOrEqual(cfg.spawnX);
  });

  it("벨트가 움직일 때는 정해진 속도로 이동", () => {
    const s1 = stepLine(createLine(4), 0.01, cfg);
    const x0 = s1.parts[0].x;
    const s2 = stepLine(s1, 1, cfg);
    expect(x0 - s2.parts[0].x).toBeCloseTo(cfg.speed * 1, 9);
    expect(s2.moving).toBe(true);
  });
});

describe("집어 가기", () => {
  it("센서 위 부품을 꺼내 주고 목록에서 뺌 → 다음 걸음에 벨트 재가동", () => {
    const s = run(createLine(5), 60);
    const before = s.parts.length;
    const r = pickAtSensor(s, cfg);
    expect(r.part).not.toBeNull();
    expect(r.state.parts).toHaveLength(before - 1);
    expect(r.state.parts.some((p) => p.id === r.part!.id)).toBe(false);
    expect(stepLine(r.state, 0.1, cfg).moving).toBe(true);
  });

  it("센서에 부품이 없으면 아무것도 안 꺼냄", () => {
    const s = stepLine(createLine(6), 0.01, cfg);
    const r = pickAtSensor(s, cfg);
    expect(r.part).toBeNull();
    expect(r.state).toBe(s);
  });

  it("원본 상태는 바뀌지 않음", () => {
    const s = run(createLine(7), 60);
    const copy = JSON.parse(JSON.stringify(s));
    pickAtSensor(s, cfg);
    stepLine(s, 1, cfg);
    expect(s).toEqual(copy);
  });
});

describe("부품 생성", () => {
  it("같은 시드 → 같은 부품들, 다른 시드 → 다른 부품들", () => {
    const a = run(createLine(42), 120);
    const b = run(createLine(42), 120);
    const c = run(createLine(43), 120);
    expect(a.parts).toEqual(b.parts);
    expect(a.parts).not.toEqual(c.parts);
  });

  it("불량률 약 20%, 깨짐·색 불량 둘 다 나옴 (2000개)", () => {
    let rng = 123;
    const counts = { none: 0, chipped: 0, color: 0 };
    for (let i = 0; i < 2000; i++) {
      const r = generatePart(rng, i, cfg);
      rng = r.rng;
      counts[r.part.defect]++;
    }
    const rate = (counts.chipped + counts.color) / 2000;
    expect(rate).toBeGreaterThan(0.16);
    expect(rate).toBeLessThan(0.24);
    expect(counts.chipped).toBeGreaterThan(100);
    expect(counts.color).toBeGreaterThan(100);
  });

  it("정상은 기준 색 근처(±6°)·깨짐 없음, 색 불량은 35~70° 어긋남, 깨짐은 모서리 하나 0.4~0.6 크기", () => {
    let rng = 7;
    for (let i = 0; i < 500; i++) {
      const r = generatePart(rng, i, cfg);
      rng = r.rng;
      const p = r.part;
      const dh = Math.abs(p.hue - cfg.hue);
      if (p.defect === "none") {
        expect(dh).toBeLessThanOrEqual(6);
        expect(p.chip).toBeNull();
      } else if (p.defect === "color") {
        expect(dh).toBeGreaterThanOrEqual(35);
        expect(dh).toBeLessThanOrEqual(70);
        expect(p.chip).toBeNull();
      } else {
        expect(dh).toBeLessThanOrEqual(6);
        expect([0, 1, 2, 3]).toContain(p.chip!.corner);
        expect(p.chip!.size).toBeGreaterThanOrEqual(0.4);
        expect(p.chip!.size).toBeLessThanOrEqual(0.6);
      }
    }
  });
});
