import { describe, expect, it } from "vitest";
import { createFactory } from "./factory";
import { factoryChips } from "./simStatus";

const base = createFactory(1);
const binned = (defect: "none" | "chipped", verdict: "ok" | "chipped") => ({ part: { ...base.line.parts[0] ?? { id: 0, x: 0, hue: 212, chip: null }, defect }, verdict });

describe("공장 시뮬레이터 상태 칩", () => {
  it("처음: 준비, 처리 0개, 로봇 대기, 비전 준비, 벨트 0개", () => {
    const { chips, summary } = factoryChips(base, false);
    expect(chips.map((c) => c.id)).toEqual(["run", "done", "robot", "vision", "belt"]);
    expect(chips.map((c) => c.value)).toEqual(["준비", "0개 · 정확도 —", "대기", "준비", "0개"]);
    expect(summary).toContain("처리 0개");
  });

  it("가동 중 / 일시정지, 처리 수·정확도, 로봇 단계와 사이클, 벨트 위 부품 수", () => {
    const fs = {
      ...base,
      time: 12,
      bins: { ok: [binned("none", "ok"), binned("chipped", "ok"), binned("none", "ok")], ng: [binned("chipped", "chipped")] },
      stats: { processed: 4, misjudged: 1, cycleTimes: [2.26] },
      cell: { ...base.cell, phase: "move" as const },
      line: { ...base.line, parts: [{ id: 9, x: 0.5, defect: "none" as const, hue: 212, chip: null }] },
    };
    const v = (running: boolean) => Object.fromEntries(factoryChips(fs, running).chips.map((c) => [c.id, c.value]));
    expect(v(true).run).toBe("가동 중");
    expect(v(false).run).toBe("일시정지");
    expect(v(true).done).toBe("4개 · 정확도 75%");
    expect(v(true).robot).toBe("이동 · 사이클 2.3s");
    expect(v(true).belt).toBe("1개");
  });

  it("비전: 마지막 판정 (정상 = ok, 불량 = ng 색)", () => {
    const shot = (verdict: "ok" | "chipped" | "color") => ({ ...base, lastShot: { partId: 1, image: { width: 1, height: 1, data: [] }, result: { verdict } } }) as never;
    expect(factoryChips(shot("ok"), true).chips[3]).toMatchObject({ value: "정상", tone: "ok" });
    expect(factoryChips(shot("chipped"), true).chips[3]).toMatchObject({ value: "깨짐", tone: "ng" });
    expect(factoryChips(shot("color"), true).chips[3]).toMatchObject({ value: "색 불량", tone: "ng" });
  });

  it("병목이면 벨트 칩에 표시", () => {
    const fs = { ...base, time: 30, stats: { ...base.stats, cycleTimes: [9, 9] }, bins: { ok: [binned("none", "ok")], ng: [] } };
    expect(factoryChips(fs, true).chips[4].value).toBe("0개 · 병목");
  });
});
