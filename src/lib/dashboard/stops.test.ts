import { describe, expect, it } from "vitest";
import { SHIFT, type ShiftConfig, type Stop, planStops } from "./stops";

const cfg = (seed: number, recalEvery: number | null = 7200): ShiftConfig => ({ seed, recalEvery, linSpeed: 50 });

/** 정렬·겹침 없음·근무 시간 안 — 틀린 곳 문장 또는 null */
function scheduleProblem(stops: Stop[], length: number): string | null {
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    if (!(s.start >= 0 && s.end <= length && s.end > s.start)) return `${i}번 범위 밖 ${s.start}~${s.end}`;
    if (i > 0 && s.start < stops[i - 1].end - 1e-9) return `${i - 1}·${i}번 겹침`;
  }
  return null;
}

describe("planStops — 정지 일정", () => {
  it("같은 시드 = 같은 일정, 다른 시드 = 다른 걸림", () => {
    expect(planStops(cfg(1))).toEqual(planStops(cfg(1)));
    const jams = (s: number) => planStops(cfg(s)).filter((x) => x.kind === "jam").map((x) => x.start);
    expect(jams(1)).not.toEqual(jams(2));
  });

  it("점심은 정확히 4시간째부터 60분, 하나", () => {
    const lunch = planStops(cfg(5)).filter((x) => x.kind === "lunch");
    expect(lunch).toEqual([{ kind: "lunch", start: 4 * 3600, end: 5 * 3600 }]);
  });

  it("시드 300개: 정렬, 겹치지 않음, 모두 근무 시간 안", () => {
    let firstBad: string | null = null;
    for (let seed = 1; seed <= 300 && !firstBad; seed++) {
      for (const every of [7200, 14400, null]) {
        const bad = scheduleProblem(planStops(cfg(seed, every)), SHIFT.length);
        if (bad) firstBad = `시드 ${seed} 재보정 ${every}: ${bad}`;
      }
    }
    expect(firstBad).toBeNull();
  });

  it("걸림: 시드 300개 평균 간격 30~60분, 길이 1~3분 (근무 끝에서 잘린 것 제외)", () => {
    let gaps = 0, nGaps = 0, firstBad: string | null = null;
    for (let seed = 1; seed <= 300; seed++) {
      const jams = planStops(cfg(seed, null)).filter((x) => x.kind === "jam");
      for (let i = 0; i < jams.length; i++) {
        const len = jams[i].end - jams[i].start;
        if (jams[i].end < SHIFT.length && (len < SHIFT.jamMin - 1e-9 || len > SHIFT.jamMax + 1e-9)) firstBad ??= `시드 ${seed}: 길이 ${len}`;
        if (i > 0) { gaps += jams[i].start - jams[i - 1].end; nGaps++; }
      }
    }
    expect(firstBad).toBeNull();
    const mean = gaps / nGaps / 60;
    expect(mean).toBeGreaterThan(30);
    expect(mean).toBeLessThan(60);
  });

  it("재보정 2시간: 2h · (4h 는 점심이라) 5h 이후 · 6h, 각 5분 — 다른 정지에 밀려도 3분 이내", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const recal = planStops(cfg(seed, 7200)).filter((x) => x.kind === "recal");
      expect(recal.map((r) => r.end - r.start)).toEqual([300, 300, 300]);
      const nominal = [7200, 5 * 3600, 6 * 3600];
      recal.forEach((r, i) => {
        expect(r.start).toBeGreaterThanOrEqual(nominal[i]);
        expect(r.start).toBeLessThanOrEqual(nominal[i] + 3 * 60 + 300);
      });
    }
  });

  it("재보정 안 함 → 재보정 0개", () => {
    expect(planStops(cfg(3, null)).some((x) => x.kind === "recal")).toBe(false);
  });

  it("짧은 근무(테스트용 길이): 모두 그 길이 안, 점심이 근무 뒤면 없음", () => {
    const stops = planStops(cfg(4), 7200);
    expect(scheduleProblem(stops, 7200)).toBeNull();
    expect(stops.some((x) => x.kind === "lunch")).toBe(false);
  });
});
