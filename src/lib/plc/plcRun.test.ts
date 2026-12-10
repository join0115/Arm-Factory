import { describe, expect, it } from "vitest";
import { type FactoryState, createFactory, stepFactory } from "../factory/factory";
import { backToFollow, clearForced, enterForce, followTick, forceTick, recentlyOn, startFollow, toggleInput } from "./plcRun";

const DT = 1 / 60;

describe("따라 보기 — 공장과 나란히", () => {
  it("첫 스캔에 운전 버튼이 눌린 것으로: 운전 중, 부품이 없으면 벨트 운전", () => {
    const r = followTick(startFollow(), createFactory(2026), DT);
    expect(r.memory.bits).toMatchObject({ M0: true, Y0: true });
    expect(r.scans).toBe(1);
    expect(r.inputs.X5).toBe(true);
    expect(followTick(r, createFactory(2026), DT).inputs.X5).toBe(false); // 눌렀다 뗌
  });

  it("집기 시작(Y1)은 한 스캔만 켜지지만 0.5초 동안 '방금 켜짐', 0.6초 뒤엔 아님", () => {
    let fs: FactoryState = createFactory(2026);
    let r = startFollow();
    for (let k = 0; k < 60 * 60 && !r.memory.bits.Y1; k++) {
      fs = stepFactory(fs, DT);
      r = followTick(r, fs, DT);
    }
    expect(r.memory.bits.Y1).toBe(true);
    fs = stepFactory(fs, DT);
    r = followTick(r, fs, DT);
    expect(r.memory.bits.Y1).toBe(false); // 로봇이 움직이기 시작 → 대기 아님
    expect(recentlyOn(r, "Y1")).toBe(true);
    r = followTick(r, fs, 0.6);
    expect(recentlyOn(r, "Y1")).toBe(false);
  });
});

describe("직접 해 보기 — 강제 입력", () => {
  const fs = createFactory(2026);
  const base = enterForce(followTick(startFollow(), fs, DT), fs);

  it("들어갈 때 지금 입력이 강제 입력의 시작값 (운전 버튼은 뗀 상태)", () => {
    expect(base.mode).toBe("force");
    expect(base.forced).toMatchObject({ X0: false, X3: true, X5: false });
  });

  it("비상정지를 켜면 벨트가 멈춤", () => {
    const r = forceTick(toggleInput(base, "X4"), DT);
    expect(r.memory.bits).toMatchObject({ Y0: false, M0: false });
  });

  it("운전 버튼은 0.3초만 눌림, 다른 입력은 누를 때마다 켜고 끔", () => {
    const pressed = toggleInput(base, "X5");
    expect(forceTick(pressed, 0.1).inputs.X5).toBe(true);
    expect(forceTick(forceTick(pressed, 0.31), DT).inputs.X5).toBe(false);
    expect(toggleInput(toggleInput(base, "X0"), "X0").forced.X0).toBe(false);
  });

  it("입력 모두 끄기: 강제 입력이 전부 0 (비상정지 포함), 기억은 그대로", () => {
    const r = clearForced(toggleInput(toggleInput(base, "X0"), "X4"));
    expect(Object.values(r.forced).some(Boolean)).toBe(false);
    expect(r.memory).toBe(base.memory);
  });

  it("센서 고장을 한 번에 5초 흘려도 타이머는 3초에서 멈추고 알람", () => {
    const r = forceTick(toggleInput(base, "X0"), 5);
    expect(r.memory.timers.T0).toBeLessThanOrEqual(3);
    expect(r.memory.bits.Y4).toBe(true);
  });

  it("따라 보기로 돌아오면 강제 입력은 버리고 공장 기준으로 다시: 비상정지로 꺼진 운전이 살아나고 벨트 = 실제", () => {
    const stopped = forceTick(toggleInput(base, "X4"), DT);
    const back = backToFollow(stopped);
    expect(back.mode).toBe("follow");
    expect(back.forced).toEqual({});
    const r = followTick(back, fs, DT);
    expect(r.memory.bits.M0).toBe(true);
    expect(!!r.memory.bits.Y0).toBe(fs.line.moving);
  });
});
