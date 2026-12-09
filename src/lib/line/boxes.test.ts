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
import { BOX_GAP, BOX_W, CONVEYOR_SPEED, FILL_X, UNLOAD, WAIT_X } from "./layout";

const doll = (id: number) => ({ id, kind: "common" as const, defect: "none" as const });
const run = (b: BoxLine, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) b = stepBoxes(b, 1 / 60);
  return b;
};
const fill = (b: BoxLine, ids: number[]) => ids.reduce((acc, id) => addDoll(acc, doll(id)), b);
const TRAVEL = (FILL_X - UNLOAD.x) / CONVEYOR_SPEED;
/** 상자 n 개를 가득 채울 인형 id (1, 2, 3 …) — 상자 용량이 바뀌어도 같은 뜻 */
const boxesOf = (n: number, from = 1) => Array.from({ length: n * BOX_CAPACITY }, (_, i) => from + i);

describe("상자 채우기 (출구 아래)", () => {
  it("처음엔 출구 아래 빈 상자 L-1 하나", () => {
    const b = createBoxLine();
    expect(b.boxes).toHaveLength(1);
    expect(b.boxes[0]).toMatchObject({ lot: 1, items: [], x: FILL_X, closed: false });
  });

  it("인형 1개가 들어가면 바로 닫혀 출발, 인형에는 로트 번호가 붙음 (원근님 결정: 3개 → 1개)", () => {
    expect(BOX_CAPACITY).toBe(1);
    const b = fill(createBoxLine(), [10]);
    expect(b.boxes).toHaveLength(1);
    expect(b.boxes[0]).toMatchObject({ lot: 1, closed: true });
    expect(b.boxes[0].items.map((d) => [d.id, d.lot])).toEqual([[10, 1]]);
  });

  it("새 빈 상자 L-2 는 앞 상자가 출구 자리를 다 빠져나간 뒤에 나타남 (겹쳐 보이지 않게, 원근님 결정)", () => {
    let b = fill(createBoxLine(), [10]);
    const clear = BOX_W / CONVEYOR_SPEED; // 상자 폭만큼 지나가는 시간
    b = run(b, clear - 0.2);
    expect(b.boxes.some((x) => !x.closed)).toBe(false);
    b = run(b, 0.4);
    expect(b.boxes[1]).toMatchObject({ lot: 2, items: [], closed: false, x: FILL_X });
    expect(FILL_X - b.boxes[0].x).toBeGreaterThanOrEqual(BOX_W - 1e-9);
  });

  it("그사이 인형이 나오면 바로 새 상자에 담아 잃어버리지 않음", () => {
    const b = fill(createBoxLine(), [10, 11]);
    expect(b.boxes.map((x) => [x.lot, x.items.map((d) => d.id)])).toEqual([[1, [10]], [2, [11]]]);
    expect(boxCount(b)).toBe(2);
  });

  it("어느 순간에도 출구 자리의 빈 상자와 닫힌 상자가 겹치지 않음 (인형 사이 간격이 상자가 빠지는 시간보다 길면)", () => {
    let b = createBoxLine();
    for (let k = 0; k < 6; k++) {
      b = addDoll(b, doll(k));
      for (let t = 0; t < 4; t += 1 / 60) {
        b = stepBoxes(b, 1 / 60);
        const open = b.boxes.find((x) => !x.closed);
        if (open) for (const x of b.boxes.filter((y) => y.closed)) expect(Math.abs(open.x - x.x)).toBeGreaterThanOrEqual(BOX_W - 1e-9);
      }
    }
  });

  it("원본 상태는 바뀌지 않음", () => {
    const a = createBoxLine();
    addDoll(a, doll(1));
    expect(a.boxes[0].items).toEqual([]);
  });
});

describe("컨베이어", () => {
  it("닫힌 상자는 하역 칸까지 이동해 멈춤 (거리 ÷ 속도 근처), 채우는 상자는 그대로", () => {
    let b = fill(createBoxLine(), boxesOf(1));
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
    let b = fill(createBoxLine(), boxesOf(3));
    b = run(b, TRAVEL + 10);
    expect(b.boxes.map((x) => x.lot)).toEqual([1, 2, 3, 4]);
    expect(b.boxes[0].x).toBeCloseTo(UNLOAD.x, 6);
    expect(b.boxes[1].x).toBeCloseTo(WAIT_X, 6);
    expect(b.boxes[2].x).toBeCloseTo(WAIT_X + BOX_GAP, 6);
    expect(b.boxes.map((x) => boxStatus(b, x))).toEqual(["unloading", "waiting", "waiting", "filling"]);
  });

  it("앞 상자가 비워지면 뒤 상자가 하역 칸으로 당겨짐", () => {
    let b = run(fill(createBoxLine(), boxesOf(2)), TRAVEL + 5);
    for (let i = 0; i < BOX_CAPACITY; i++) b = takeDoll(b).line;
    expect(b.boxes.map((x) => x.lot)).toEqual([2, 3]);
    expect(boxStatus(b, b.boxes[0])).toBe("moving");
    b = run(b, (WAIT_X - UNLOAD.x) / CONVEYOR_SPEED + 0.2);
    expect(unloading(b)?.lot).toBe(2);
  });
});

describe("하역 (로봇이 꺼냄)", () => {
  it("넣은 순서대로 하나씩, 다 꺼내면 상자 제거, 하역 칸에 상자가 없으면 null", () => {
    const ids = boxesOf(1, 7);
    let b = fill(createBoxLine(), ids);
    expect(takeDoll(b).doll).toBeNull(); // 아직 이동 전
    b = run(b, TRAVEL + 1);
    const got: number[] = [];
    for (let i = 0; i < BOX_CAPACITY; i++) {
      const r = takeDoll(b);
      got.push(r.doll!.id);
      b = r.line;
    }
    expect(got).toEqual(ids);
    expect(b.boxes.map((x) => x.lot)).toEqual([2]);
    expect(takeDoll(b).doll).toBeNull();
  });
});

describe("게임 끝: 채우던 상자 마감", () => {
  it("덜 찬 상자도 닫혀서 출발, 새 빈 상자는 놓지 않음", () => {
    // 용량이 1이면 덜 찬 상자가 생기지 않으므로 그런 상태를 직접 만듦 (규칙은 용량과 무관)
    const full = fill(createBoxLine(), boxesOf(1));
    const filling = { lot: 2, x: FILL_X, closed: false, items: [{ id: 99, kind: "common" as const, defect: "none" as const, lot: 2 }] };
    const partial: BoxLine = { ...full, boxes: [full.boxes[0], filling], nextLot: 3 };
    let b = closeFilling(partial);
    expect(b.boxes.map((x) => [x.lot, x.items.length, x.closed])).toEqual([[1, BOX_CAPACITY, true], [2, 1, true]]);
    b = run(b, TRAVEL + 10);
    expect(boxStatus(b, b.boxes[1])).toBe("waiting");
  });

  it("빈 상자는 치움 → 상자 없음", () => {
    const b = closeFilling(fill(createBoxLine(), boxesOf(1)));
    expect(b.boxes.map((x) => x.lot)).toEqual([1]);
    expect(closeFilling(createBoxLine()).boxes).toEqual([]);
  });

  it("마감한 뒤에는 시간이 지나도 새 빈 상자를 놓지 않음", () => {
    const b = run(closeFilling(fill(createBoxLine(), boxesOf(1))), 20);
    expect(b.boxes.some((x) => !x.closed)).toBe(false);
  });
});

describe("인형 보존", () => {
  it("넣고·움직이고·꺼내는 어떤 순서에서도 넣은 수 = 상자 안 + 꺼낸 수, 겹치는 상자 없음", () => {
    let b = createBoxLine();
    let added = 0, taken = 0, s = 1;
    // 매 걸음 expect 를 수십만 번 부르면 느려서(CI 5초 초과) 일반 비교로 보고, 처음 어긋난 순간만 기록
    let firstBad: string | null = null;
    for (let step = 0; step < 6000 && !firstBad; step++) {
      s = (Math.imul(s, 1103515245) + 12345) >>> 0;
      const r = (s >>> 16) % 100;
      if (r < 3) b = addDoll(b, doll(++added));
      else if (r < 6) {
        const t = takeDoll(b);
        if (t.doll) taken++;
        b = t.line;
      }
      b = stepBoxes(b, 1 / 60);
      if (boxCount(b) !== added - taken) firstBad = `걸음 ${step}: 상자 안 ${boxCount(b)} ≠ 넣은 ${added} - 꺼낸 ${taken}`;
      const xs = b.boxes.filter((x) => x.closed).map((x) => x.x);
      for (let i = 1; i < xs.length && !firstBad; i++)
        if (xs[i] - xs[i - 1] < BOX_GAP - 1e-9) firstBad = `걸음 ${step}: 상자 ${i - 1}·${i} 간격 ${(xs[i] - xs[i - 1]).toFixed(4)} < ${BOX_GAP}`;
    }
    expect(firstBad).toBeNull();
    expect(taken).toBeGreaterThan(10);
  });
});
