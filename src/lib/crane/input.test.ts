import { describe, expect, it } from "vitest";
import { DEFAULT_CRANE as C } from "./crane";
import { NO_KEYS, ignoreGameKeys, keysToInput, pitMapPoint } from "./input";

describe("키·버튼 → 크레인 입력 (← → 좌우, ↑ 안쪽, ↓ 앞쪽)", () => {
  it("아무것도 안 누르면 0, 0", () => expect(keysToInput(NO_KEYS)).toEqual({ dir: 0, depth: 0 }));
  it("↑ = 안쪽(-1), ↓ = 앞쪽(+1)", () => {
    expect(keysToInput({ ...NO_KEYS, up: true }).depth).toBe(-1);
    expect(keysToInput({ ...NO_KEYS, down: true }).depth).toBe(1);
  });
  it("반대 방향을 같이 누르면 그 축은 0, 다른 축은 그대로 (대각선)", () => {
    expect(keysToInput({ ...NO_KEYS, left: true, right: true, down: true })).toEqual({ dir: 0, depth: 1 });
    expect(keysToInput({ ...NO_KEYS, right: true, up: true })).toEqual({ dir: 1, depth: -1 });
  });
  it("화면 버튼은 그 축에서 키보다 우선", () => {
    expect(keysToInput({ ...NO_KEYS, left: true, up: true, button: { dir: 1, depth: 0 } })).toEqual({ dir: 1, depth: -1 });
    expect(keysToInput({ ...NO_KEYS, down: true, button: { dir: 0, depth: -1 } })).toEqual({ dir: 0, depth: -1 });
  });
});

describe("위에서 본 지도 좌표", () => {
  const rect = { x: 10, y: 20, w: 200, h: 80 };
  it("앞쪽(+z)이 지도 아래, 안쪽(-z)이 지도 위", () => {
    expect(pitMapPoint(rect, 0.8, C.pitHalfDepth).y).toBeCloseTo(100, 9);
    expect(pitMapPoint(rect, 0.8, -C.pitHalfDepth).y).toBeCloseTo(20, 9);
  });
  it("출구(레일 왼쪽 끝)부터 더미 오른쪽 끝까지가 지도 너비 안", () => {
    const l = pitMapPoint(rect, C.railMin, 0).x;
    const r = pitMapPoint(rect, C.pitMax, 0).x;
    expect(l).toBeGreaterThan(10);
    expect(r).toBeLessThan(210);
    expect(l).toBeLessThan(r);
  });
});

describe("키보드: 화면 조작 키를 무시할 곳 (글자 입력 칸·탭 버튼)", () => {
  const el = (tagName: string, role: string | null = null) => ({ tagName, getAttribute: (n: string) => (n === "role" ? role : null) });
  it("글자 입력 칸·여러 줄 입력·고르기 칸 → 무시", () => {
    expect(ignoreGameKeys(el("INPUT"))).toBe(true);
    expect(ignoreGameKeys(el("TEXTAREA"))).toBe(true);
    expect(ignoreGameKeys(el("SELECT"))).toBe(true);
  });
  it("오른쪽 탭 버튼(role=tab) → 무시 (← → 는 탭 이동)", () => expect(ignoreGameKeys(el("BUTTON", "tab"))).toBe(true));
  it("보통 버튼·페이지 본문 → 크레인 조작", () => {
    expect(ignoreGameKeys(el("BUTTON"))).toBe(false);
    expect(ignoreGameKeys(el("BODY"))).toBe(false);
    expect(ignoreGameKeys(null)).toBe(false);
  });
});
