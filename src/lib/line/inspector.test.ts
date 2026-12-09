import { describe, expect, it } from "vitest";
import { DEFAULT_ARM as ARM, PHI_DOWN, forwardKinematics, jointPositions, normalizeAngle, toDeg } from "../robotics/kinematics";
import { poseAt } from "../robotics/program";
import { DEFAULT_CAMERA } from "../factory/vision";
import { type Defect, type DollKind, PRIZES } from "../crane/prizes";
import type { LineDoll } from "./boxes";
import { BIN_X, CAMERA, SHOW_Y, UNLOAD } from "./layout";
import { type InspectPhase, type InspectorState, binFor, createInspector, stepInspector } from "./inspector";

const DT = 1 / 60;
const CLEAN = { ...DEFAULT_CAMERA, noise: 0, brightnessJitter: 0 };
const KINDS: DollKind[] = ["common", "uncommon", "rare"];
const DEFECTS: Defect[] = ["none", "eye", "tear"];

/** 하역 칸 상자를 흉내: 로봇이 집은(took) 인형만 앞에서 빠짐 */
function feed(s: InspectorState, box: LineDoll[], seconds: number, watch?: (s: InspectorState, box: LineDoll[]) => void) {
  const q = [...box];
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    const r = stepInspector(s, DT, q[0] ?? null);
    if (r.took) {
      expect(r.took.id).toBe(q[0].id);
      q.shift();
    }
    s = r.state;
    watch?.(s, q);
  }
  return { s, left: q };
}

const doll = (id: number, kind: DollKind, defect: Defect = "none"): LineDoll => ({ id, kind, defect, lot: 1 });
const placed = (s: InspectorState) => Object.values(s.bins).reduce((n, b) => n + b.length, 0);

describe("고정 위치와 경로", () => {
  it("모든 고정 위치에서 그리퍼가 정확히 그 좌표, 수직 아래: 하역 집기(종류별 높이)·카메라 위·4개 칸", () => {
    const s = createInspector(1);
    for (const k of KINDS) expect(s.poses[`pick_${k}`].target).toEqual({ x: UNLOAD.x, y: UNLOAD.y + PRIZES[k].h / 2 });
    expect(s.poses.show.target).toEqual({ x: CAMERA.x, y: SHOW_Y });
    for (const b of ["common", "uncommon", "rare", "reject"] as const) expect(s.poses[`bin_${b}`].target.x).toBe(BIN_X[b]);
    for (const [name, { target, q }] of Object.entries(s.poses)) {
      const p = forwardKinematics(ARM, q);
      expect(p.x, name).toBeCloseTo(target.x, 6);
      expect(p.y, name).toBeCloseTo(target.y, 6);
      expect(Math.abs(normalizeAngle(p.phi - PHI_DOWN)), name).toBeLessThan(1e-6);
    }
  });

  it("모든 경로 내내 팔꿈치 15cm 이상·손목 꺾임 150° 이하, 인형을 든 이동 중엔 인형 바닥이 카메라·칸 벽보다 높음", () => {
    const s = createInspector(1);
    for (const [name, prog] of Object.entries(s.motions)) {
      const T = prog.segments[0].duration;
      for (let i = 0; i <= 100; i++) {
        const q = poseAt(prog, { seg: 0, t: (T * i) / 100 }).q;
        expect(jointPositions(ARM, q)[1].y, `${name} 팔꿈치`).toBeGreaterThanOrEqual(0.15);
        expect(Math.abs(toDeg(normalizeAngle(q[2]))), `${name} 손목`).toBeLessThanOrEqual(150);
        if (name === "show" || name.startsWith("move")) {
          expect(forwardKinematics(ARM, q).y - PRIZES.common.h / 2, name).toBeGreaterThan(CAMERA.y + 0.02);
        }
      }
    }
  });
});

describe("검사·분류 동작", () => {
  it("인형 하나: 대기 → 접근 → 하강 → 집기 → 상승 → 카메라 → 촬영 → 이동 → 놓기 → 복귀 → 대기", () => {
    const seen: InspectPhase[] = ["wait"];
    feed(createInspector(1, CLEAN), [doll(1, "rare")], 40, (s) => {
      if (seen.at(-1) !== s.phase) seen.push(s.phase);
    });
    expect(seen).toEqual(["wait", "approach", "descend", "grip", "lift", "show", "shoot", "move", "release", "return", "wait"]);
  });

  it("인형은 그리퍼가 닫히는 순간 상자에서 빠짐, 상승~이동 동안 그리퍼 닫힘", () => {
    feed(createInspector(1, CLEAN), [doll(1, "common")], 40, (s, box) => {
      // 놓기(그리퍼가 열리는 0.3초) 동안엔 아직 그리퍼에 있음 — 정리·공장 로봇과 같은 방식
      const holding = ["lift", "show", "shoot", "move", "release"].includes(s.phase);
      expect(s.held !== null, s.phase).toBe(holding);
      if (["approach", "descend"].includes(s.phase)) expect(box).toHaveLength(1);
      if (holding) expect(box).toHaveLength(0);
      if (["lift", "show", "shoot", "move"].includes(s.phase)) expect(s.gripper).toBe("closed");
      if (["wait", "approach", "descend", "return"].includes(s.phase)) expect(s.gripper).toBe("open");
    });
  });

  it("잡음 0: 종류 3 × 불량 3 = 9개 모두 정답 칸으로 (정상 → 그 종류 칸, 불량 → 불량함)", () => {
    const box = KINDS.flatMap((k, i) => DEFECTS.map((d, j) => doll(i * 3 + j + 1, k, d)));
    const { s, left } = feed(createInspector(1, CLEAN), box, 9 * 15);
    expect(left).toEqual([]);
    expect(s.records).toHaveLength(9);
    expect(s.records.every((r) => r.correct)).toBe(true);
    for (const k of KINDS) expect(s.bins[k].map((d) => d.id)).toEqual([box.find((d) => d.kind === k && d.defect === "none")!.id]);
    expect(s.bins.reject).toHaveLength(6);
  });

  it("목적지는 정답이 아니라 판정을 따름: 잡음 큰 카메라로 20개 → 모든 기록에서 칸 = binFor(판정), 틀린 판정도 있음", () => {
    const box = Array.from({ length: 20 }, (_, i) => doll(i + 1, KINDS[i % 3], DEFECTS[(i >> 1) % 3]));
    const { s } = feed(createInspector(7, { ...DEFAULT_CAMERA, noise: 40 }), box, 20 * 15);
    expect(s.records).toHaveLength(20);
    for (const r of s.records) {
      expect(r.bin).toBe(binFor(r.result));
      expect(s.bins[r.bin].some((d) => d.id === r.doll.id)).toBe(true);
    }
    expect(s.records.some((r) => !r.correct)).toBe(true);
  });

  it("촬영 직후 마지막 사진(이미지·판정)이 남음 (화면 카메라 카드용)", () => {
    let shot = false;
    feed(createInspector(1, CLEAN), [doll(1, "uncommon", "eye")], 40, (s) => {
      if (s.phase === "move" && s.lastShot) {
        shot = true;
        expect(s.lastShot.doll.id).toBe(1);
        expect(s.lastShot.result.defect).toBe("eye");
        expect(s.lastShot.image.data.length).toBeGreaterThan(0);
      }
    });
    expect(shot).toBe(true);
  });

  it("인형 수 보존: 상자 + 들고 있음 + 4개 칸 = 처음 수, 사이클 타임 기록", () => {
    const box = Array.from({ length: 6 }, (_, i) => doll(i + 1, KINDS[i % 3]));
    const { s } = feed(createInspector(3), box, 90, (st, left) => {
      expect(left.length + (st.held ? 1 : 0) + placed(st)).toBe(6);
    });
    expect(placed(s)).toBe(6);
    expect(s.cycleTimes).toHaveLength(6);
    for (const c of s.cycleTimes) {
      expect(c).toBeGreaterThan(6);
      expect(c).toBeLessThan(14);
    }
  });

  it("큰 시간 간격(5초 한 번)에도 단계를 건너뛰지 않고, 한 번에 하나만 집음", () => {
    let s = createInspector(1, CLEAN);
    const box = [doll(1, "common"), doll(2, "rare")];
    let tookCount = 0;
    for (let i = 0; i < 10; i++) {
      const r = stepInspector(s, 5, box[0] ?? null);
      if (r.took) {
        tookCount++;
        box.shift();
      }
      s = r.state;
    }
    expect(tookCount).toBe(2);
    expect(s.records.map((r) => r.doll.id)).toEqual([1, 2]);
  });

  it("한 번 호출에 여러 사이클(30초)이 지나도 같은 인형을 두 번 집지 않음 (상자는 호출이 끝나야 갱신됨)", () => {
    const r = stepInspector(createInspector(1, CLEAN), 30, doll(1, "common"));
    expect(r.took?.id).toBe(1);
    expect(r.state.records.map((x) => x.doll.id)).toEqual([1]);
    expect(r.state.phase).toBe("wait");
  });

  it("원본 상태는 바뀌지 않음", () => {
    const s = createInspector(1);
    const before = JSON.stringify({ phase: s.phase, q: s.q, records: s.records });
    stepInspector(s, 3, doll(1, "common"));
    expect(JSON.stringify({ phase: s.phase, q: s.q, records: s.records })).toBe(before);
  });
});
