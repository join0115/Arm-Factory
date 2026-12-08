import { describe, expect, it } from "vitest";
import type { CraneEvent } from "./crane";
import {
  EMPTY_RECORD,
  SORT_PHASES,
  addGameToRecord,
  inventory,
  noticeFor,
  parseRecord,
  serializeRecord,
} from "./display";
import type { DollKind } from "./prizes";

const kinds: Record<number, DollKind> = { 1: "common", 2: "uncommon", 3: "rare" };

describe("noticeFor — 방금 결과 알림", () => {
  it("뽑음: 인형 이름과 점수", () => {
    const n = noticeFor([{ type: "delivered", id: 3 }], kinds)!;
    expect(n.tone).toBe("good");
    expect(n.text).toContain("반짝별");
    expect(n.text).toContain("+5점");
  });

  it("놓침: 다음엔 어떻게 하면 되는지 안내", () => {
    const n = noticeFor([{ type: "missed" }], kinds)!;
    expect(n.tone).toBe("bad");
    expect(n.text).toContain("한가운데");
  });

  it("옮기다 더미에 떨어뜨림", () => {
    const n = noticeFor([{ type: "dropped", id: 2, into: "pit" }], kinds)!;
    expect(n.tone).toBe("bad");
    expect(n.text).toContain("네모네");
  });

  it("미끄러졌는데 출구로 들어감: 같은 걸음의 '뽑음'과 합쳐 한 번만, 운 좋음", () => {
    const ev: CraneEvent[] = [
      { type: "dropped", id: 1, into: "exit" },
      { type: "delivered", id: 1 },
    ];
    const n = noticeFor(ev, kinds)!;
    expect(n.tone).toBe("lucky");
    expect(n.text).toContain("+1점");
  });

  it("잡기 성공 순간(아직 출구 전)이나 아무 일 없음 → 알림 없음", () => {
    expect(noticeFor([{ type: "grabbed", id: 1 }], kinds)).toBeNull();
    expect(noticeFor([], kinds)).toBeNull();
  });
});

describe("inventory — 내가 뽑은 인형", () => {
  it("종류별 개수와 점수 합", () => {
    const inv = inventory([
      { id: 1, kind: "common" },
      { id: 4, kind: "common" },
      { id: 3, kind: "rare" },
    ]);
    expect(inv.counts).toEqual({ common: 2, uncommon: 0, rare: 1 });
    expect(inv.points).toBe(7);
  });
});

describe("정리 로봇 단계 표시", () => {
  it("8단계, 상태 머신과 같은 순서, 한국어 이름·설명", () => {
    expect(SORT_PHASES.map((p) => p.id)).toEqual(["wait", "approach", "descend", "grip", "lift", "move", "release", "return"]);
    for (const p of SORT_PHASES) expect(p.label && p.desc).toBeTruthy();
  });
});

describe("브라우저 기록 — 최고 점수·판 수·모은 인형", () => {
  it("판을 더하면 판 수 +1, 최고 점수 갱신, 모은 인형 누적", () => {
    let r = addGameToRecord(EMPTY_RECORD, 12, [{ id: 1, kind: "common" }, { id: 2, kind: "rare" }]);
    r = addGameToRecord(r, 8, [{ id: 5, kind: "uncommon" }]);
    expect(r).toEqual({ best: 12, plays: 2, collected: { common: 1, uncommon: 1, rare: 1 } });
  });

  it("저장 → 읽기 왕복", () => {
    const r = addGameToRecord(EMPTY_RECORD, 20, [{ id: 1, kind: "rare" }]);
    expect(parseRecord(serializeRecord(r))).toEqual({ record: r, corrupt: false });
  });

  it("저장된 게 없으면 빈 기록, 깨졌거나 이상한 값이면 빈 기록 + 깨짐 표시 (멈추지 않음)", () => {
    expect(parseRecord(null)).toEqual({ record: EMPTY_RECORD, corrupt: false });
    for (const bad of ["{", "[]", '{"v":1,"best":-3,"plays":1,"collected":{"common":0,"uncommon":0,"rare":0}}', '{"v":1,"best":"many"}', '{"v":2}']) {
      expect(parseRecord(bad), bad).toEqual({ record: EMPTY_RECORD, corrupt: true });
    }
  });

  it("원본 기록은 바뀌지 않음", () => {
    const r = addGameToRecord(EMPTY_RECORD, 3, []);
    addGameToRecord(r, 9, [{ id: 1, kind: "common" }]);
    expect(r).toEqual({ best: 3, plays: 1, collected: { common: 0, uncommon: 0, rare: 0 } });
    expect(EMPTY_RECORD.plays).toBe(0);
  });
});
