import { describe, expect, it } from "vitest";
import { type Joints, deg, forwardKinematics, DEFAULT_ARM } from "./kinematics";
import { type ArmChipInput, armChips } from "./simStatus";

const HOME: Joints = [deg(70), deg(-100), deg(-60)];
const base: ArmChipInput = { q: HOME, mode: "down", play: { status: "idle", active: null }, problem: null, singular: false, nearLimit: false };

describe("로봇팔 시뮬레이터 상태 칩", () => {
  it("끝점 X·Y(mm), 관절 각도, 모드, 재생, 상태", () => {
    const fk = forwardKinematics(DEFAULT_ARM, HOME);
    const { chips, summary } = armChips(base);
    expect(chips.map((c) => c.id)).toEqual(["tip", "joints", "mode", "play", "state"]);
    expect(chips[0].value).toBe(`X ${(fk.x * 1000).toFixed(0)} · Y ${(fk.y * 1000).toFixed(0)} mm`);
    expect(chips[1].value).toBe("70° · -100° · -60°");
    expect(chips.slice(2).map((c) => c.value)).toEqual(["수직 잡기", "대기", "정상"]);
    expect(chips[4].tone).toBe("ok");
    expect(summary).toContain("수직 잡기");
  });

  it("재생 중·일시정지는 향하는 포인트 번호와 함께", () => {
    const v = (status: "playing" | "paused", active: number | null) => armChips({ ...base, play: { status, active } }).chips[3].value;
    expect(v("playing", 1)).toBe("▶ 재생 P2");
    expect(v("paused", 0)).toBe("⏸ 일시정지 P1");
    expect(v("playing", null)).toBe("▶ 재생");
  });

  it("상태: 못 가는 곳(빨강) > 특이점·관절 한계(주의) > 정상", () => {
    const st = (o: Partial<ArmChipInput>) => armChips({ ...base, ...o }).chips[4];
    expect(st({ problem: "unreachable", singular: true })).toMatchObject({ value: "닿을 수 없음", tone: "ng" });
    expect(st({ problem: "joint_limit" })).toMatchObject({ value: "관절 범위 밖", tone: "ng" });
    expect(st({ problem: "floor" })).toMatchObject({ value: "바닥에 닿음", tone: "ng" });
    expect(st({ singular: true })).toMatchObject({ value: "특이점 근처", tone: "ng" });
    expect(st({ nearLimit: true })).toMatchObject({ value: "관절 한계 근처", tone: "ng" });
    expect(armChips({ ...base, mode: "free" }).chips[2].value).toBe("자유");
    expect(armChips({ ...base, mode: "lock" }).chips[2].value).toBe("각도 유지");
  });
});
