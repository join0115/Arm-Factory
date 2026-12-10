import { describe, expect, it } from "vitest";
import { capLabel, cfgText, sameCfg } from "./labels";

describe("capLabel — 폭포 막대 위 숫자 (분)", () => {
  it("손실은 − 붙여 분으로 반올림, 합계·결과는 그냥", () => {
    expect(capLabel(5460, "loss")).toBe("−91");
    expect(capLabel(28800, "total")).toBe("480");
    expect(capLabel(12900, "result")).toBe("215");
  });

  it("반올림하면 0분인 손실은 숫자를 숨김 (−0 이 보이지 않게, 값은 마우스·표로)", () => {
    expect(capLabel(0.3, "loss")).toBe("");
    expect(capLabel(29, "loss")).toBe("");
    expect(capLabel(30, "loss")).toBe("−1");
  });
});

describe("cfgText · sameCfg — 보이는 결과가 어떤 조건인지", () => {
  it("재보정 · 직선 속도 · 시드", () => {
    expect(cfgText({ seed: 2026, recalEvery: 7200, linSpeed: 50 })).toBe("재보정 2시간 · 직선 50% · 시드 2026");
    expect(cfgText({ seed: 7, recalEvery: null, linSpeed: 100 })).toBe("재보정 안 함 · 직선 100% · 시드 7");
  });

  it("세 값이 모두 같아야 같은 조건", () => {
    const a = { seed: 2026, recalEvery: 7200, linSpeed: 50 as const };
    expect(sameCfg(a, { ...a })).toBe(true);
    expect(sameCfg(a, { ...a, seed: 2027 })).toBe(false);
    expect(sameCfg(a, { ...a, recalEvery: null })).toBe(false);
    expect(sameCfg(a, { ...a, linSpeed: 100 })).toBe(false);
    expect(sameCfg(a, null)).toBe(false);
  });
});
