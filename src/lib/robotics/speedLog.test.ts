import { describe, expect, it } from "vitest";
import { type SpeedSample, nearestSample, peakSpeeds, pushSample } from "./speedLog";

const s = (t: number, a = 0, b = 0, c = 0): SpeedSample => ({ t, qd: [a, b, c] });

describe("pushSample — 최근 N초 속도 기록", () => {
  it("뒤에 붙이고, 창(window)보다 오래된 것은 버림", () => {
    let log: SpeedSample[] = [];
    for (let t = 0; t <= 10; t += 1) log = pushSample(log, s(t), 4);
    expect(log.map((x) => x.t)).toEqual([6, 7, 8, 9, 10]);
  });

  it("원본 배열은 바꾸지 않음 (React 상태로 쓰기 위해)", () => {
    const log = [s(0), s(1)];
    const next = pushSample(log, s(2), 10);
    expect(log).toHaveLength(2);
    expect(next).not.toBe(log);
  });

  it("시간이 뒤로 가면(새로 재생 시작) 처음부터 새로 기록", () => {
    const log = [s(3), s(4), s(5)];
    expect(pushSample(log, s(0), 10)).toEqual([s(0)]);
  });

  it("같은 시각이 또 오면(일시정지 직후 첫 장면 등) 마지막 값을 바꿈 — 그래프가 세로로 튀지 않게", () => {
    const log = [s(1, 5), s(2, 6)];
    expect(pushSample(log, s(2, 7), 10)).toEqual([s(1, 5), s(2, 7)]);
  });
});

describe("peakSpeeds — 관절별 최고 속도 크기", () => {
  it("부호와 상관없이 절댓값 최대", () => {
    expect(peakSpeeds([s(0, 1, -5, 2), s(1, -3, 4, 0)])).toEqual([3, 5, 2]);
  });
  it("기록이 없으면 0", () => {
    expect(peakSpeeds([])).toEqual([0, 0, 0]);
  });
});

describe("nearestSample — 마우스 위치(시각)에 가장 가까운 기록", () => {
  const log = [s(0), s(1), s(2), s(4)];
  it("가장 가까운 시각의 기록", () => {
    expect(nearestSample(log, 1.4)?.t).toBe(1);
    expect(nearestSample(log, 3.1)?.t).toBe(4);
    expect(nearestSample(log, -5)?.t).toBe(0);
    expect(nearestSample(log, 99)?.t).toBe(4);
  });
  it("기록이 없으면 null", () => {
    expect(nearestSample([], 1)).toBeNull();
  });
});
