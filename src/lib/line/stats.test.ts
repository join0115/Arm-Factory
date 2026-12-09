import { describe, expect, it } from "vitest";
import type { Defect, DollKind } from "../crane/prizes";
import { createPlant } from "./plant";
import type { Bin, ShotRecord } from "./inspector";
import { summarizeLine } from "./stats";

function rec(id: number, lot: number, truth: [DollKind, Defect], judged: [DollKind | null, Defect | "unknown"], bin: Bin): ShotRecord {
  const correct = judged[0] === truth[0] && judged[1] === truth[1];
  return {
    doll: { id, kind: truth[0], defect: truth[1], lot },
    result: { kind: judged[0], defect: judged[1], fill: 0, holes: 2, asym: 0, hue: 0 },
    bin,
    correct,
    at: id,
  };
}

describe("summarizeLine — 라인 실적", () => {
  it("기록이 없으면 정확도·수율은 null, 나머지 0", () => {
    const s = summarizeLine(createPlant(1));
    expect(s).toMatchObject({ shipped: 0, rejected: 0, escaped: 0, falseReject: 0, misjudged: 0, accuracy: null, yieldRate: null, perMinute: 0 });
    expect(s.lots).toEqual([{ lot: 1, total: 0, shipped: 0, rejected: 0, status: "filling" }]);
  });

  it("출하·불량함·유출·정상 폐기·오판·정확도·수율·분당 처리", () => {
    const p0 = createPlant(1);
    const records = [
      rec(1, 1, ["common", "none"], ["common", "none"], "common"), // 정상 → 출하 (정답)
      rec(2, 1, ["rare", "eye"], ["rare", "eye"], "reject"), // 불량 → 불량함 (정답)
      rec(3, 1, ["uncommon", "none"], ["uncommon", "eye"], "reject"), // 정상 폐기 (오판)
      rec(4, 2, ["common", "tear"], ["common", "none"], "common"), // 유출 (오판)
    ];
    const p = { ...p0, time: 120, boxes: { boxes: [], nextLot: 3, refill: false }, inspector: { ...p0.inspector, records } };
    const s = summarizeLine(p);
    expect(s).toMatchObject({ shipped: 2, rejected: 2, escaped: 1, falseReject: 1, misjudged: 2, accuracy: 0.5, yieldRate: 0.5, perMinute: 2 });
    expect(s.lots).toEqual([
      { lot: 1, total: 3, shipped: 1, rejected: 2, status: "done" },
      { lot: 2, total: 1, shipped: 1, rejected: 0, status: "done" },
    ]);
  });

  it("촬영 끝 ~ 칸에 놓기 전(옮기는 중): 그 인형은 한 번만 세고, 실적은 놓은 뒤에 집계", () => {
    const p0 = createPlant(1);
    const records = [
      rec(1, 1, ["common", "none"], ["common", "none"], "common"),
      rec(2, 2, ["rare", "none"], ["rare", "none"], "rare"), // 방금 찍음, 아직 로봇 손에
    ];
    const inspector = {
      ...p0.inspector,
      phase: "move" as const,
      held: records[1].doll,
      target: "rare" as const,
      records,
      bins: { ...p0.inspector.bins, common: [records[0].doll] },
    };
    const s = summarizeLine({ ...p0, time: 60, boxes: { boxes: [], nextLot: 3, refill: false }, inspector });
    expect(s).toMatchObject({ shipped: 1, rejected: 0, misjudged: 0, accuracy: 1, yieldRate: 1 });
    expect(s.lots).toEqual([
      { lot: 1, total: 1, shipped: 1, rejected: 0, status: "done" },
      { lot: 2, total: 1, shipped: 0, rejected: 0, status: "unloading" },
    ]);
  });
});
