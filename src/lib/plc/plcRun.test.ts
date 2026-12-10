import { describe, expect, it } from "vitest";
import { type FactoryState, createFactory, runFactory, stepFactory } from "../factory/factory";
import { backToFollow, clearForced, enterForce, followFrame, followTick, forceTick, recentlyOn, startFollow, toggleInput } from "./plcRun";

const DT = 1 / 60;

describe("따라 보기 — 공장과 나란히", () => {
  it("첫 스캔에 운전 버튼이 눌린 것으로: 운전 중, 부품이 없으면 벨트 운전", () => {
    const r = followTick(startFollow(), createFactory(2026), DT);
    expect(r.memory.bits).toMatchObject({ M0: true, Y0: true });
    expect(r.scans).toBe(1);
    expect(r.inputs.X5).toBe(true);
    expect(followTick(r, createFactory(2026), DT).inputs.X5).toBe(false); // 눌렀다 뗌
  });

  it("운전 버튼은 시간 0짜리 스캔이어도 첫 스캔 한 번만 (계속 눌린 것으로 남지 않음)", () => {
    const fs = createFactory(2026);
    const r = followTick(startFollow(), fs, 0);
    expect(r.inputs.X5).toBe(true);
    expect(followTick(r, fs, 0).inputs.X5).toBe(false);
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

describe("한 프레임 = 공장 여러 걸음: 걸음마다 스캔", () => {
  it("공장 결과는 runFactory 와 똑같음 (프레임 간격·배속 여러 가지, 0이면 그대로)", () => {
    let bad = "";
    for (const dt of [0, 0.0166, 1 / 60, 0.0172, 0.02, 0.05, 0.3]) {
      for (const speed of [1, 2, 4]) {
        let fs: FactoryState = createFactory(7);
        let r = startFollow();
        let ref: FactoryState = createFactory(7);
        for (let k = 0; k < 120; k++) {
          ({ fs, run: r } = followFrame(r, fs, dt, speed));
          ref = runFactory(ref, dt, speed);
        }
        if (JSON.stringify(fs) !== JSON.stringify(ref)) bad ||= `dt=${dt} speed=${speed}`;
        if (dt === 0 && r.scans !== 0) bad ||= "dt=0 인데 스캔함";
      }
    }
    expect(bad).toBe("");
  });

  it("프레임이 느리거나(50·20fps) 배속이 커도 집을 때마다 Y1 이 한 번씩 보이고, 매 프레임 Y0 = 실제 벨트", () => {
    let bad = "";
    for (const [fps, speed] of [[50, 1], [20, 1], [60, 2], [30, 4]] as const) {
      let fs: FactoryState = createFactory(2026);
      let r = startFollow();
      let pulses = 0;
      let beltBad = 0;
      const picked = new Set<number>();
      for (let k = 0; k < fps * 180; k++) {
        const before = r.lastOnAt.Y1;
        ({ fs, run: r } = followFrame(r, fs, 1 / fps, speed));
        if (r.lastOnAt.Y1 !== undefined && r.lastOnAt.Y1 !== before && recentlyOn(r, "Y1")) pulses++;
        if (fs.cell.held) picked.add(fs.cell.held.part.id);
        if (!!r.memory.bits.Y0 !== fs.line.moving) beltBad++;
      }
      const extra = pulses - picked.size;
      if (picked.size < 10 || extra < 0 || extra > 1 || beltBad > 0) bad ||= `${fps}fps ${speed}× 집기 ${picked.size} Y1 ${pulses} 벨트 어긋남 ${beltBad}`;
    }
    expect(bad).toBe("");
  });
});
