import { describe, expect, it } from "vitest";
import { ATTEMPTS } from "../crane/game";
import { createPlant, shippedScore } from "./plant";
import { summarizeLine } from "./stats";
import { INSPECT_STEPS, lineChips, resultCells } from "./simStatus";
import { playAll } from "./testPlayer";

describe("시뮬레이터 상태 칩 (/line)", () => {
  it("공정 단계 10개, 검사 로봇 단계와 같은 순서", () => {
    expect(INSPECT_STEPS.map((s) => s.id)).toEqual(["wait", "approach", "descend", "grip", "lift", "show", "shoot", "move", "release", "return"]);
  });

  it("시작: 진행 중, 시도 0/10, 상자 L-1 채우는 중, 비전 준비, 출하 0점", () => {
    const p = createPlant(1);
    const { chips, summary } = lineChips(p, summarizeLine(p));
    const v = Object.fromEntries(chips.map((c) => [c.id, c.value]));
    expect(v.run).toBe("진행 중");
    expect(v.crane).toBe(`시도 0/${ATTEMPTS} · 대기`);
    expect(v.box).toBe("L-1 · 채우는 중");
    expect(v.vision).toBe("준비");
    expect(v.score).toBe("0점 · 수율 —");
    expect(summary).toContain("출하 점수 0점");
  });

  it("끝난 판: 끝, 시도 10/10, 출하 점수·수율이 실제와 같음, 비전은 마지막 판정", () => {
    const p = playAll(3);
    const s = summarizeLine(p);
    const { chips } = lineChips(p, s);
    const c = Object.fromEntries(chips.map((x) => [x.id, x]));
    expect(c.run.value).toBe("끝");
    expect(c.crane.value.startsWith(`시도 ${ATTEMPTS}/${ATTEMPTS}`)).toBe(true);
    expect(c.score.value).toBe(`${shippedScore(p)}점 · 수율 ${Math.round(s.yieldRate! * 100)}%`);
    const last = p.inspector.records.at(-1)!;
    expect(c.vision.value).toBe(last.bin === "reject" ? "NG" : "OK");
    expect(c.vision.tone).toBe(last.bin === "reject" ? "ng" : "ok");
  });

  it("검사 결과 칸: 놓인 순서대로 ok/ng, 나머지는 빈칸, 항상 10칸", () => {
    const p = playAll(3);
    const cells = resultCells(p);
    expect(cells).toHaveLength(ATTEMPTS);
    const done = p.inspector.records.map((r) => (r.bin === "reject" ? "ng" : "ok"));
    expect(cells.slice(0, done.length)).toEqual(done);
    expect(cells.slice(done.length).every((c) => c === "")).toBe(true);
    expect(resultCells(createPlant(1))).toEqual(Array(ATTEMPTS).fill(""));
  });
});
