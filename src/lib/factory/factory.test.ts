import { describe, expect, it } from "vitest";
import { DEFAULT_ARM as ARM, PHI_DOWN, forwardKinematics, normalizeAngle } from "../robotics/kinematics";
import { DEFAULT_LINE, partAtSensor } from "./line";
import { DEFAULT_CAMERA } from "./vision";
import { type FactoryState, type Phase, POSES, createFactory, stepFactory } from "./factory";

const DT = 1 / 60;

/** seconds 동안 진행하며 매 걸음 관찰 */
function run(state: FactoryState, seconds: number, watch?: (s: FactoryState) => void): FactoryState {
  let s = state;
  for (let t = 0; t < seconds; t += DT) {
    s = stepFactory(s, DT);
    watch?.(s);
  }
  return s;
}

describe("createFactory — 고정 위치와 경로를 미리 계산·검사", () => {
  it("모든 고정 위치에서 그리퍼가 정확히 그 좌표, 수직 아래", () => {
    const f = createFactory(1);
    for (const [name, pose] of Object.entries(POSES)) {
      const p = forwardKinematics(ARM, f.poses[name as keyof typeof POSES]);
      expect(p.x, name).toBeCloseTo(pose.x, 6);
      expect(p.y, name).toBeCloseTo(pose.y, 6);
      expect(Math.abs(normalizeAngle(p.phi - PHI_DOWN)), name).toBeLessThan(1e-6);
    }
  });

  it("집는 위치는 센서 위, 부품 중심 높이", () => {
    expect(POSES.pick.x).toBe(DEFAULT_LINE.sensorX);
    expect(POSES.pick.y).toBeCloseTo(DEFAULT_LINE.beltY + DEFAULT_LINE.partSize / 2, 9);
  });

  it("처음엔 홈 자세에서 대기, 그리퍼 열림", () => {
    const f = createFactory(1);
    expect(f.cell.phase).toBe("wait");
    expect(f.cell.q).toEqual(f.poses.home);
    expect(f.cell.gripper).toBe("open");
  });
});

describe("stepFactory — 한 사이클", () => {
  it("상태 순서: 대기 → 접근 → 하강 → 집기 → 상승 → 이동 → 놓기 → 복귀 → 대기", () => {
    const seen: Phase[] = [];
    run(createFactory(2), 40, (s) => {
      if (seen.at(-1) !== s.cell.phase) seen.push(s.cell.phase);
    });
    expect(seen.slice(0, 9)).toEqual(["wait", "approach", "descend", "grip", "lift", "move", "release", "return", "wait"]);
  });

  it("집기 중 그리퍼가 닫히고, 들고 있는 동안(상승·이동) 닫힘, 놓은 뒤 열림", () => {
    run(createFactory(3), 40, (s) => {
      const { phase, gripper, held } = s.cell;
      if (phase === "lift" || phase === "move") {
        expect(gripper).toBe("closed");
        expect(held).not.toBeNull();
      }
      if (phase === "return" || phase === "wait" || phase === "approach") {
        expect(gripper).toBe("open");
        expect(held).toBeNull();
      }
    });
  });

  it("부품이 센서에서 기다리는 동안 벨트 정지, 집어 올리면(상승 시작) 다시 움직임", () => {
    let sawStopped = false;
    let sawRestart = false;
    run(createFactory(4), 40, (s) => {
      if (s.cell.phase === "descend" && partAtSensor(s.line)) sawStopped ||= !s.line.moving;
      if (s.cell.phase === "lift") sawRestart ||= partAtSensor(s.line) === null;
    });
    expect(sawStopped).toBe(true);
    expect(sawRestart).toBe(true);
  });

  it("카메라를 지난 부품은 모두 검사 결과가 있음 (판정은 이미지로만)", () => {
    const s = run(createFactory(5), 30);
    for (const p of s.line.parts) {
      if (p.x <= DEFAULT_LINE.cameraX) expect(s.inspections[p.id], `part ${p.id}`).toBeDefined();
    }
  });
});

describe("분류 결과", () => {
  it("판정이 정상이면 정상 상자, 불량이면 불량 상자 — 기본 카메라(잡음 10)에선 오판 0", () => {
    const s = run(createFactory(6), 240);
    const { bins, stats } = s;
    expect(stats.processed).toBeGreaterThan(15);
    expect(stats.processed).toBe(bins.ok.length + bins.ng.length);
    for (const b of bins.ok) expect(b.verdict).toBe("ok");
    for (const b of bins.ng) expect(b.verdict).not.toBe("ok");
    expect(stats.misjudged).toBe(0);
    expect(bins.ok.every((b) => b.part.defect === "none")).toBe(true);
    expect(bins.ng.length).toBeGreaterThan(0); // 불량률 20% → 이 시간이면 나옴
  });

  it("카메라 잡음이 크면 오판이 생기고, 오판 수 = 판정과 정답이 다른 부품 수", () => {
    const s = run(createFactory(7, { ...DEFAULT_CAMERA, noise: 30 }), 240);
    const all = [...s.bins.ok, ...s.bins.ng];
    const wrong = all.filter((b) => b.verdict !== (b.part.defect === "none" ? "ok" : b.part.defect)).length;
    expect(wrong).toBeGreaterThan(0);
    expect(s.stats.misjudged).toBe(wrong);
  });

  it("사이클 타임 기록 (접근 시작 → 놓기 끝), 모두 양수이고 비슷함", () => {
    const s = run(createFactory(8), 240);
    const c = s.stats.cycleTimes;
    expect(c.length).toBe(s.stats.processed);
    for (const t of c) expect(t).toBeGreaterThan(0);
    expect(Math.max(...c) - Math.min(...c)).toBeLessThan(0.5); // 정상/불량 상자 거리 차이 정도
  });

  it("같은 시드 → 같은 결과 (재현 가능)", () => {
    const a = run(createFactory(9), 120);
    const b = run(createFactory(9), 120);
    expect(a.stats).toEqual(b.stats);
    expect(a.cell.q).toEqual(b.cell.q);
  });
});
