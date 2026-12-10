import { describe, expect, it } from "vitest";
import {
  DEFAULT_ARM as ARM,
  PHI_DOWN,
  forwardKinematics,
  inverseKinematics,
  jointPositions,
  normalizeAngle,
  toDeg,
} from "../robotics/kinematics";
import { DEFAULT_LINE, partAtSensor } from "./line";
import { poseAt } from "../robotics/program";
import { DEFAULT_CAMERA } from "./vision";
import { type FactoryState, type Phase, POSES, createFactory, runFactory, stepFactory } from "./factory";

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

  it("고정 위치는 팔꿈치가 가장 높은 자세 — 팔이 바닥에 눕거나 손목이 접히지 않게 (스크린샷 2: 정상 상자 위에서 팔꿈치 5cm, 손목 181°)", () => {
    const f = createFactory(1);
    for (const [name, pose] of Object.entries(POSES)) {
      const chosen = f.poses[name as keyof typeof POSES];
      const elbowY = jointPositions(ARM, chosen)[1].y;
      for (const b of ["up", "down"] as const) {
        const r = inverseKinematics(ARM, { ...pose, phi: PHI_DOWN }, b);
        if (r.ok) expect(elbowY, name).toBeGreaterThanOrEqual(jointPositions(ARM, r.q)[1].y - 1e-9);
      }
      expect(Math.abs(toDeg(normalizeAngle(chosen[2]))), `${name} 손목 꺾임`).toBeLessThanOrEqual(150);
    }
  });

  it("모든 경로 내내 팔꿈치 15cm 이상·손목 꺾임 150° 이하, 옮기는 중엔 그리퍼가 상자 테두리보다 높음", () => {
    const f = createFactory(1);
    for (const [name, prog] of Object.entries(f.motions)) {
      const T = prog.segments[0].duration;
      for (let i = 0; i <= 100; i++) {
        const q = poseAt(prog, { seg: 0, t: (T * i) / 100 }).q;
        expect(jointPositions(ARM, q)[1].y, `${name} 팔꿈치`).toBeGreaterThanOrEqual(0.15);
        expect(Math.abs(toDeg(normalizeAngle(q[2]))), `${name} 손목`).toBeLessThanOrEqual(150);
        if (name.startsWith("move") || name.startsWith("return"))
          expect(forwardKinematics(ARM, q).y, `${name} 그리퍼`).toBeGreaterThan(0.1);
      }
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

describe("runFactory — 화면 한 프레임만큼 진행 (배속·잘게 나누기)", () => {
  it("배속 4×, 0.1초 → 시뮬레이션 0.4초, 한 번에 1/60초를 넘지 않게 나눠 진행", () => {
    const s0 = createFactory(10);
    const r = runFactory(s0, 0.1, 4);
    expect(r.time).toBeCloseTo(0.4, 9);
    // 같은 결과 = 0.4초를 24번(1/60 이하)으로 나눠 직접 진행한 것
    let m = s0;
    for (let i = 0; i < 24; i++) m = stepFactory(m, 0.4 / 24);
    expect(r.cell.q).toEqual(m.cell.q);
    expect(r.line.parts).toEqual(m.line.parts);
  });

  it("탭을 오래 비웠다 돌아와도(5초) 한 프레임은 최대 0.1초 × 배속만 진행 — 순간이동 없음", () => {
    expect(runFactory(createFactory(11), 5, 1).time).toBeCloseTo(0.1, 9);
    expect(runFactory(createFactory(11), 5, 2).time).toBeCloseTo(0.2, 9);
  });

  it("시간이 0 이하면 그대로", () => {
    const s0 = createFactory(12);
    expect(runFactory(s0, 0, 4)).toBe(s0);
    expect(runFactory(s0, -1, 1)).toBe(s0);
  });

  it("배속을 바꿔도 같은 시뮬레이션 시간이면 결과가 거의 같음 (빨리 감기일 뿐)", () => {
    let a = createFactory(13);
    let b = createFactory(13);
    for (let i = 0; i < 600; i++) a = runFactory(a, 1 / 60, 1); // 10초
    for (let i = 0; i < 150; i++) b = runFactory(b, 1 / 60, 4); // 10초
    expect(b.time).toBeCloseTo(a.time, 6);
    expect(b.cell.phase).toBe(a.cell.phase);
    expect(b.line.parts.map((p) => p.id)).toEqual(a.line.parts.map((p) => p.id));
  });
});

describe("카메라 설정", () => {
  it("공장은 카메라 설정을 복사해서 가짐 — 넘겨준 설정 객체를 나중에 바꿔도 공장은 그대로", () => {
    const cam = { ...DEFAULT_CAMERA, noise: 15 };
    const f = createFactory(1, cam);
    expect(f.camera).not.toBe(cam);
    cam.noise = 99;
    expect(f.camera.noise).toBe(15);
    expect(createFactory(1).camera).not.toBe(DEFAULT_CAMERA);
  });
});

describe("직선 속도 옵션 (대시보드 이상 사이클용)", () => {
  const runFor = (f: FactoryState, seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) f = stepFactory(f, 1 / 60);
    return f;
  };
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

  it("옵션을 안 주면 지금과 똑같음", () => {
    const a = runFor(createFactory(7), 300);
    const b = runFor(createFactory(7, DEFAULT_CAMERA, {}), 300);
    expect(b.stats).toEqual(a.stats);
    expect(b.bins.ok.length).toBe(a.bins.ok.length);
  });

  it("직선 100% 는 사이클이 더 짧음 (5.0~6.2초)", () => {
    const slow = avg(runFor(createFactory(7), 300).stats.cycleTimes);
    const fast = avg(runFor(createFactory(7, DEFAULT_CAMERA, { linSpeed: 100 }), 300).stats.cycleTimes);
    expect(fast).toBeLessThan(slow);
    expect(fast).toBeGreaterThan(5.0);
    expect(fast).toBeLessThan(6.2);
  });
});
