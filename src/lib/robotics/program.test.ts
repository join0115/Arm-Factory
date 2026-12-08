import { describe, expect, it } from "vitest";
import { type Joints, DEFAULT_ARM as ARM, PHI_DOWN, deg, forwardKinematics, inverseKinematicsFixedOrientation } from "./kinematics";
import {
  type Compiled,
  type TeachPoint,
  DEFAULT_LIMITS,
  advance,
  compileProgram,
  describeFailure,
  movePoint,
  parseProgram,
  poseAt,
  previewPath,
  serializeProgram,
} from "./program";

function at(x: number, y: number): Joints {
  const r = inverseKinematicsFixedOrientation(ARM, { x, y }, PHI_DOWN, [deg(60), deg(-60), deg(-90)]);
  if (!r.ok) throw new Error(`테스트 준비 실패: (${x}, ${y}) ${r.reason}`);
  return r.q;
}

let nextId = 0;
function pt(q: Joints, over: Partial<TeachPoint> = {}): TeachPoint {
  return { id: `p${nextId++}`, q, motion: "PTP", speed: 100, gripper: "open", ...over };
}

const START = at(0.2, 0.3);
const A = pt(at(0.35, 0.2));
const B = pt(at(0.35, 0.08), { motion: "LIN", gripper: "closed" });
const C = pt(at(-0.3, 0.2), { gripper: "open" });

function mustCompile(points: TeachPoint[], loop = false): Compiled {
  const r = compileProgram(ARM, START, points, DEFAULT_LIMITS, loop);
  if (!r.ok) throw new Error(`컴파일 실패: P${r.index + 1} ${r.reason}`);
  return r.program;
}

function close(a: Joints, b: Joints, digits = 9) {
  for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i], digits);
}

describe("compileProgram — 재생 전 전체 구간 미리 계산", () => {
  it("현재 위치 → P1 → P2 → P3 순서의 구간, PTP 는 저장한 관절 각도에 정확히 도착", () => {
    const prog = mustCompile([A, B, C]);
    expect(prog.segments.map((s) => s.toIndex)).toEqual([0, 1, 2]);
    expect(prog.segments.map((s) => s.motion)).toEqual(["PTP", "LIN", "PTP"]);
    close(poseAt(prog, { seg: 0, t: 0 }).q, START);
    close(poseAt(prog, { seg: 0, t: prog.segments[0].duration }).q, A.q);
    close(poseAt(prog, { seg: 2, t: prog.segments[2].duration }).q, C.q);
  });

  it("LIN 구간은 그리퍼가 직선으로 이동해 저장한 위치에 도착", () => {
    const prog = mustCompile([A, B]);
    const seg = prog.segments[1];
    const end = forwardKinematics(ARM, poseAt(prog, { seg: 1, t: seg.duration }).q);
    const goal = forwardKinematics(ARM, B.q);
    expect(end.x).toBeCloseTo(goal.x, 6);
    expect(end.y).toBeCloseTo(goal.y, 6);
    const mid = forwardKinematics(ARM, poseAt(prog, { seg: 1, t: seg.duration / 2 }).q);
    expect(Math.abs(mid.x - goal.x)).toBeLessThan(1e-4); // 수직 하강 → x 그대로
  });

  it("반복을 켜면 마지막 → P1 구간이 추가됨", () => {
    const prog = mustCompile([A, B, C], true);
    expect(prog.segments.map((s) => s.toIndex)).toEqual([0, 1, 2, 0]);
  });

  it("포인트가 없으면 구간 없음", () => {
    expect(mustCompile([]).segments).toEqual([]);
  });

  it("불가능한 LIN 이 있으면 몇 번째 포인트·몇 % 지점인지와 함께 거부", () => {
    const low1 = pt(at(0.35, 0.05));
    const low2 = pt(at(-0.35, 0.05), { motion: "LIN" });
    const r = compileProgram(ARM, START, [A, low1, low2], DEFAULT_LIMITS, false);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.index).toBe(2); // P3 으로 가는 구간
    expect(r.reason).toBe("joint_limit");
    expect(r.at).toBeGreaterThan(0.4);
    expect(r.at).toBeLessThan(0.6);
  });

  it("반복 구간(마지막 → P1)도 미리 검사", () => {
    // 구간의 이동 방식은 '도착하는 포인트'의 것을 쓴다 → 반복 구간(P2 → P1)은 P1 의 방식(LIN)
    const p1 = pt(at(0.35, 0.05), { motion: "LIN" }); // 오른쪽 낮은 곳
    const p2 = pt(at(-0.35, 0.05)); // 왼쪽 낮은 곳, PTP 로 감 → 가능
    expect(compileProgram(ARM, START, [p1, p2], DEFAULT_LIMITS, false).ok).toBe(true);
    // 반복을 켜면 P2 → P1 을 직선으로 낮게 횡단해야 해서 거부
    const r = compileProgram(ARM, START, [p1, p2], DEFAULT_LIMITS, true);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.index).toBe(0);
      expect(r.reason).toBe("joint_limit");
    }
  });

  it("PTP 도 미리 검사: 양 끝은 바닥 위지만 가는 도중 팔이 바닥을 뚫으면 거부", () => {
    // 무작위 1539쌍 중 8쌍에서 발생한 실제 사례 (도중 58.5% 지점)
    const from: Joints = [deg(62.2), deg(-66.9), deg(224.4)];
    const to = pt([deg(66.2), deg(-142.7), deg(-173.5)]);
    const r = compileProgram(ARM, from, [to], DEFAULT_LIMITS, false);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.index).toBe(0);
    expect(r.reason).toBe("floor");
    expect(r.at).toBeGreaterThan(0.5);
    expect(r.at).toBeLessThan(0.7);
  });

  it("관절 범위 밖·바닥 아래로 저장된 포인트(저장소 조작 등)는 거부", () => {
    const bad = pt([deg(250), deg(0), deg(0)]); // 어깨 한계 190° 초과
    const r = compileProgram(ARM, START, [A, bad], DEFAULT_LIMITS, false);
    expect(r).toMatchObject({ ok: false, index: 1, reason: "joint_limit", at: 1 });
    const under = pt([deg(-10), deg(-30), deg(0)]); // 팔꿈치가 바닥 아래
    expect(compileProgram(ARM, START, [under], DEFAULT_LIMITS, false)).toMatchObject({ ok: false, reason: "floor" });
  });

  it("속도 50% 면 구간 시간이 정확히 2배 (속도 ×0.5, 가속도 ×0.25 → 슬로모션)", () => {
    const full = mustCompile([A, C]);
    const half = mustCompile([A, { ...C, speed: 50 }]);
    expect(half.segments[1].duration).toBeCloseTo(full.segments[1].duration * 2, 9);
    expect(half.segments[0].duration).toBeCloseTo(full.segments[0].duration, 9); // P1 은 그대로
  });
});

describe("advance — 시간 흐름에 따라 재생 진행", () => {
  it("구간 끝을 넘는 시간은 다음 구간으로 이월", () => {
    const prog = mustCompile([A, B, C]);
    const d0 = prog.segments[0].duration;
    const r = advance(prog, { seg: 0, t: 0 }, d0 + 0.1, { loop: false, stepMode: false });
    expect(r.state.seg).toBe(1);
    expect(r.state.t).toBeCloseTo(0.1, 9);
    expect(r.done).toBe(false);
  });

  it("반복 없이 끝까지 가면 마지막 포인트에서 끝(done)", () => {
    const prog = mustCompile([A, B, C]);
    const r = advance(prog, { seg: 0, t: 0 }, 999, { loop: false, stepMode: false });
    expect(r.done).toBe(true);
    close(poseAt(prog, r.state).q, C.q);
  });

  it("반복이면 마지막 → P1 다음에 P2 로 가는 구간(1)부터 다시 — 현재 위치 → P1 구간은 처음 한 번만", () => {
    const prog = mustCompile([A, B, C], true);
    const total = prog.segments.reduce((s, g) => s + g.duration, 0);
    const r = advance(prog, { seg: 0, t: 0 }, total + 0.05, { loop: true, stepMode: false });
    expect(r.done).toBe(false);
    expect(r.state.seg).toBe(1);
    expect(r.state.t).toBeCloseTo(0.05, 9);
  });

  it("한 단계 모드: 큰 시간이 와도 다음 포인트에 도착하면 멈춤", () => {
    const prog = mustCompile([A, B, C]);
    const r = advance(prog, { seg: 0, t: 0 }, 999, { loop: false, stepMode: true });
    expect(r.arrived).toBe(true);
    expect(r.state.seg).toBe(0);
    expect(r.state.t).toBe(prog.segments[0].duration);
    // 멈춘 자리에서 다시 한 단계 → 다음 포인트까지
    const r2 = advance(prog, r.state, 999, { loop: false, stepMode: true });
    expect(r2.state.seg).toBe(1);
    expect(r2.state.t).toBe(prog.segments[1].duration);
  });

  it("구간이 없으면 바로 끝", () => {
    const prog = mustCompile([]);
    expect(advance(prog, { seg: 0, t: 0 }, 1, { loop: false, stepMode: false }).done).toBe(true);
  });
});

describe("poseAt — 화면에 그릴 자세·그리퍼·목표 포인트", () => {
  it("그리퍼는 포인트에 도착한 뒤 바뀜 (이동 중엔 출발 포인트의 상태)", () => {
    const prog = mustCompile([A, B, C]);
    const seg1 = prog.segments[1]; // A(열림) → B(닫힘)
    expect(poseAt(prog, { seg: 1, t: seg1.duration / 2 }).gripper).toBe("open");
    expect(poseAt(prog, { seg: 1, t: seg1.duration }).gripper).toBe("closed");
    expect(poseAt(prog, { seg: 2, t: 0.01 }).gripper).toBe("closed");
    expect(poseAt(prog, { seg: 1, t: 0 }).target).toBe(1);
  });

  it("시작 구간(현재 위치 → P1) 동안은 열림", () => {
    const prog = mustCompile([pt(A.q, { gripper: "closed" })]);
    expect(poseAt(prog, { seg: 0, t: 0 }).gripper).toBe("open");
  });
});

describe("저장/불러오기", () => {
  it("저장한 것을 그대로 불러옴", () => {
    const points = [A, B, C];
    const r = parseProgram(serializeProgram(points));
    expect(r).toEqual({ ok: true, points });
  });

  it("저장된 것이 없으면(null) 빈 목록", () => {
    expect(parseProgram(null)).toEqual({ ok: true, points: [] });
  });

  it("깨진 JSON · 모양이 틀린 데이터는 거부 (프로그램이 멈추지 않게)", () => {
    expect(parseProgram("{not json").ok).toBe(false);
    expect(parseProgram(JSON.stringify({ version: 1, points: [{ ...A, q: [1, 2] }] })).ok).toBe(false);
    expect(parseProgram(JSON.stringify({ version: 1, points: [{ ...A, motion: "FLY" }] })).ok).toBe(false);
    expect(parseProgram(JSON.stringify({ version: 1, points: [{ ...A, q: [1, 2, "x"] }] })).ok).toBe(false);
    expect(parseProgram(JSON.stringify({ version: 2, points: [] })).ok).toBe(false);
    expect(parseProgram(JSON.stringify([A])).ok).toBe(false);
  });

  it("속도는 10~100% 로 맞춤", () => {
    const r = parseProgram(JSON.stringify({ version: 1, points: [{ ...A, speed: 500 }, { ...B, speed: 1 }] }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.points.map((p) => p.speed)).toEqual([100, 10]);
  });
});

describe("movePoint — 목록 순서 바꾸기", () => {
  const [p, q, r] = [pt(A.q), pt(B.q), pt(C.q)];
  it("위/아래로 한 칸 이동", () => {
    expect(movePoint([p, q, r], 1, -1)).toEqual([q, p, r]);
    expect(movePoint([p, q, r], 1, 1)).toEqual([p, r, q]);
  });
  it("맨 위에서 위로, 맨 아래에서 아래로는 그대로 (원본은 안 바뀜)", () => {
    const list = [p, q, r];
    expect(movePoint(list, 0, -1)).toEqual([p, q, r]);
    expect(movePoint(list, 2, 1)).toEqual([p, q, r]);
    expect(movePoint(list, 0, 1)).not.toBe(list);
    expect(list).toEqual([p, q, r]);
  });
});

describe("describeFailure — 재생 거부 이유를 사람이 읽는 문장으로", () => {
  it("구간 중간에서 막히면 어느 포인트로 가는 어떤 이동의 몇 % 지점인지", () => {
    const points = [A, pt(B.q, { motion: "LIN" })];
    expect(describeFailure({ index: 1, reason: "joint_limit", at: 0.487 }, points)).toBe(
      "P2로 가는 직선 이동 49% 지점에서 관절 회전 범위를 넘어요",
    );
    expect(describeFailure({ index: 0, reason: "floor", at: 0.5 }, points)).toBe(
      "P1로 가는 관절 이동 50% 지점에서 팔이 바닥에 닿아요",
    );
  });

  it("포인트 자체가 문제면(at = 1) 그 위치를 말함", () => {
    expect(describeFailure({ index: 2, reason: "unreachable", at: 1 }, [A, B, C])).toBe("P3 위치에 팔이 닿지 않아요");
  });

  it("급한 자세 변화(jump)는 특이점 근처라고 안내", () => {
    expect(describeFailure({ index: 0, reason: "jump", at: 0.3 }, [pt(A.q, { motion: "LIN" })])).toBe(
      "P1로 가는 직선 이동 30% 지점에서 관절이 갑자기 크게 돌아야 해요 (특이점 근처)",
    );
  });
});

describe("describeFailure — 한국어 조사", () => {
  it("숫자 읽기에 받침이 있으면(0·3·6: 영·삼·육) '으로', 아니면 '로'", () => {
    const many = Array.from({ length: 10 }, () => pt(A.q));
    const say = (i: number) => describeFailure({ index: i, reason: "floor", at: 0.5 }, many).split(" ")[0];
    expect([0, 1, 2, 3, 5, 6, 9].map(say)).toEqual(["P1로", "P2로", "P3으로", "P4로", "P6으로", "P7로", "P10으로"]);
  });
});

describe("previewPath — 캔버스에 그릴 포인트 사이 경로", () => {
  const fk = (q: Joints) => forwardKinematics(ARM, q);

  it("P1→P2, P2→P3 구간: 양 끝이 포인트 위치, 도착 포인트·이동 방식 표시", () => {
    const segs = previewPath(ARM, [A, B, C], DEFAULT_LIMITS, false);
    expect(segs.map((s) => [s.toIndex, s.motion, s.ok])).toEqual([
      [1, "LIN", true],
      [2, "PTP", true],
    ]);
    for (const [s, from, to] of [
      [segs[0], A, B],
      [segs[1], B, C],
    ] as const) {
      expect(s.points[0].x).toBeCloseTo(fk(from.q).x, 6);
      expect(s.points[0].y).toBeCloseTo(fk(from.q).y, 6);
      expect(s.points.at(-1)!.x).toBeCloseTo(fk(to.q).x, 6);
      expect(s.points.at(-1)!.y).toBeCloseTo(fk(to.q).y, 6);
    }
  });

  it("LIN 은 직선(수직 하강이면 x 그대로), PTP 는 곡선이 보이도록 여러 점", () => {
    const [lin, ptp] = previewPath(ARM, [A, B, C], DEFAULT_LIMITS, false);
    for (const p of lin.points) expect(Math.abs(p.x - fk(A.q).x)).toBeLessThan(1e-4);
    expect(ptp.points.length).toBeGreaterThan(10);
  });

  it("반복이면 마지막 → P1 구간 추가", () => {
    expect(previewPath(ARM, [A, B, C], DEFAULT_LIMITS, true).map((s) => s.toIndex)).toEqual([1, 2, 0]);
  });

  it("갈 수 없는 구간은 ok:false 와 양 끝 두 점 (빨간 점선으로 그림), 다른 구간은 계속 그림", () => {
    const low1 = pt(at(0.35, 0.05));
    const low2 = pt(at(-0.35, 0.05), { motion: "LIN" });
    const segs = previewPath(ARM, [low1, low2, A], DEFAULT_LIMITS, false);
    expect(segs[0].ok).toBe(false);
    expect(segs[0].points).toHaveLength(2);
    expect(segs[1].ok).toBe(true);
  });

  it("포인트가 2개 미만이면 그릴 구간 없음", () => {
    expect(previewPath(ARM, [], DEFAULT_LIMITS, true)).toEqual([]);
    expect(previewPath(ARM, [A], DEFAULT_LIMITS, true)).toEqual([]);
  });
});
