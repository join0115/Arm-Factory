import { describe, expect, it } from "vitest";
import {
  BOX_CAPACITY,
  type BoxLine,
  addDoll,
  boxCount,
  boxStatus,
  closeFilling,
  createBoxLine,
  stepBoxes,
  takeDoll,
  unloading,
} from "./boxes";
import { BOX_GAP, CONVEYOR_SPEED, FILL_X, UNLOAD, WAIT_X } from "./layout";

const doll = (id: number) => ({ id, kind: "common" as const, defect: "none" as const });
const run = (b: BoxLine, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) b = stepBoxes(b, 1 / 60);
  return b;
};
const fill = (b: BoxLine, ids: number[]) => ids.reduce((acc, id) => addDoll(acc, doll(id)), b);
const TRAVEL = (FILL_X - UNLOAD.x) / CONVEYOR_SPEED;

describe("상자 채우기 (출구 아래)", () => {
  it("처음엔 출구 아래 빈 상자 L-1 하나", () => {
    const b = createBoxLine();
    expect(b.boxes).toHaveLength(1);
    expect(b.boxes[0]).toMatchObject({ lot: 1, items: [], x: FILL_X, closed: false });
  });

  it(`${BOX_CAPACITY}개가 차면 닫히고 새 빈 상자 L-2, 인형에는 로트 번호가 붙음`, () => {
    const b = fill(createBoxLine(), [10, 11, 12]);
    expect(b.boxes).toHaveLength(2);
    expect(b.boxes[0]).toMatchObject({ lot: 1, closed: true });
    expect(b.boxes[0].items.map((d) => [d.id, d.lot])).toEqual([[10, 1], [11, 1], [12, 1]]);
    expect(b.boxes[1]).toMatchObject({ lot: 2, items: [], closed: false, x: FILL_X });
  });

  it("원본 상태는 바뀌지 않음", () => {
    const a = createBoxLine();
    addDoll(a, doll(1));
    expect(a.boxes[0].items).toEqual([]);
  });
});

describe("컨베이어", () => {
  it("닫힌 상자는 하역 칸까지 이동해 멈춤 (거리 ÷ 속도 근처), 채우는 상자는 그대로", () => {
    let b = fill(createBoxLine(), [1, 2, 3]);
    b = run(b, TRAVEL - 0.5);
    expect(unloading(b)).toBeNull();
    b = run(b, 1);
    expect(unloading(b)?.lot).toBe(1);
    expect(b.boxes[0].x).toBeCloseTo(UNLOAD.x, 6);
    b = run(b, 5);
    expect(b.boxes[0].x).toBeCloseTo(UNLOAD.x, 6);
    expect(b.boxes[1].x).toBe(FILL_X);
  });

  it("앞 상자가 하역 중이면 뒤 상자는 대기 칸에서 멈춤, 셋째는 그 뒤 간격 유지", () => {
    let b = fill(createBoxLine(), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    b = run(b, TRAVEL + 10);
    expect(b.boxes.map((x) => x.lot)).toEqual([1, 2, 3, 4]);
    expect(b.boxes[0].x).toBeCloseTo(UNLOAD.x, 6);
    expect(b.boxes[1].x).toBeCloseTo(WAIT_X, 6);
    expect(b.boxes[2].x).toBeCloseTo(WAIT_X + BOX_GAP, 6);
    expect(b.boxes.map((x) => boxStatus(b, x))).toEqual(["unloading", "waiting", "waiting", "filling"]);
  });

  it("앞 상자가 비워지면 뒤 상자가 하역 칸으로 당겨짐", () => {
    let b = run(fill(createBoxLine(), [1, 2, 3, 4, 5, 6]), TRAVEL + 5);
    for (let i = 0; i < 3; i++) b = takeDoll(b).line;
    expect(b.boxes.map((x) => x.lot)).toEqual([2, 3]);
    expect(boxStatus(b, b.boxes[0])).toBe("moving");
    b = run(b, (WAIT_X - UNLOAD.x) / CONVEYOR_SPEED + 0.2);
    expect(unloading(b)?.lot).toBe(2);
  });
});

describe("하역 (로봇이 꺼냄)", () => {
  it("넣은 순서대로 하나씩, 다 꺼내면 상자 제거, 하역 칸에 상자가 없으면 null", () => {
    let b = fill(createBoxLine(), [7, 8, 9]);
    expect(takeDoll(b).doll).toBeNull(); // 아직 이동 전
    b = run(b, TRAVEL + 1);
    const got: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = takeDoll(b);
      got.push(r.doll!.id);
      b = r.line;
    }
    expect(got).toEqual([7, 8, 9]);
    expect(b.boxes.map((x) => x.lot)).toEqual([2]);
    expect(takeDoll(b).doll).toBeNull();
  });
});

describe("게임 끝: 채우던 상자 마감", () => {
  it("덜 찬 상자도 닫혀서 출발, 새 빈 상자는 놓지 않음", () => {
    let b = closeFilling(fill(createBoxLine(), [1, 2, 3, 4]));
    expect(b.boxes.map((x) => [x.lot, x.items.length, x.closed])).toEqual([[1, 3, true], [2, 1, true]]);
    b = run(b, TRAVEL + 10);
    expect(boxStatus(b, b.boxes[1])).toBe("waiting");
  });

  it("빈 상자는 치움 → 상자 없음", () => {
    const b = closeFilling(fill(createBoxLine(), [1, 2, 3]));
    expect(b.boxes.map((x) => x.lot)).toEqual([1]);
    expect(closeFilling(createBoxLine()).boxes).toEqual([]);
  });
});

describe("인형 보존", () => {
  it("넣고·움직이고·꺼내는 어떤 순서에서도 넣은 수 = 상자 안 + 꺼낸 수, 겹치는 상자 없음", () => {
    let b = createBoxLine();
    let added = 0, taken = 0, s = 1;
    for (let step = 0; step < 6000; step++) {
      s = (Math.imul(s, 1103515245) + 12345) >>> 0;
      const r = (s >>> 16) % 100;
      if (r < 3) b = addDoll(b, doll(++added));
      else if (r < 6) {
        const t = takeDoll(b);
        if (t.doll) taken++;
        b = t.line;
      }
      b = stepBoxes(b, 1 / 60);
      expect(boxCount(b)).toBe(added - taken);
      const xs = b.boxes.filter((x) => x.closed).map((x) => x.x);
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(BOX_GAP - 1e-9);
    }
    expect(taken).toBeGreaterThan(10);
  });
});
