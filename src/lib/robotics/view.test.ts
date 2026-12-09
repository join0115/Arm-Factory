import { describe, expect, it } from "vitest";
import { fitView, screenToWorld, worldToScreen } from "./view";

const WORLD = { minX: -0.75, maxX: 0.75, minY: -0.1, maxY: 0.75 };

describe("화면 ↔ 월드 좌표 변환", () => {
  const view = fitView(800, 500, WORLD);

  it("월드에서 위쪽(y+)은 화면에서 위쪽(px y 감소)", () => {
    const a = worldToScreen(view, { x: 0, y: 0 });
    const b = worldToScreen(view, { x: 0, y: 0.1 });
    expect(b.y).toBeLessThan(a.y);
  });

  it("왕복 변환하면 원래 점", () => {
    for (const p of [{ x: 0, y: 0 }, { x: 0.3, y: 0.2 }, { x: -0.6, y: 0.7 }]) {
      const back = screenToWorld(view, worldToScreen(view, p));
      expect(back.x).toBeCloseTo(p.x, 12);
      expect(back.y).toBeCloseTo(p.y, 12);
    }
  });

  it("보여줄 영역이 여백 안에 모두 들어온다", () => {
    const corners = [
      { x: WORLD.minX, y: WORLD.minY },
      { x: WORLD.maxX, y: WORLD.maxY },
    ];
    for (const c of corners) {
      const s = worldToScreen(view, c);
      expect(s.x).toBeGreaterThanOrEqual(24 - 1e-9);
      expect(s.x).toBeLessThanOrEqual(800 - 24 + 1e-9);
      expect(s.y).toBeGreaterThanOrEqual(24 - 1e-9);
      expect(s.y).toBeLessThanOrEqual(500 - 24 + 1e-9);
    }
  });

  it("가로세로 비율이 유지된다 (원이 찌그러지지 않음)", () => {
    const o = worldToScreen(view, { x: 0, y: 0 });
    const r = worldToScreen(view, { x: 0.1, y: 0 });
    const u = worldToScreen(view, { x: 0, y: 0.1 });
    expect(r.x - o.x).toBeCloseTo(o.y - u.y, 12);
  });

  it("좁은 화면(모바일)에서도 영역이 들어온다", () => {
    const narrow = fitView(360, 600, WORLD);
    const left = worldToScreen(narrow, { x: WORLD.minX, y: 0 });
    const right = worldToScreen(narrow, { x: WORLD.maxX, y: 0 });
    expect(left.x).toBeGreaterThanOrEqual(24 - 1e-9);
    expect(right.x).toBeLessThanOrEqual(360 - 24 + 1e-9);
  });
});

describe("아주 작은 화면 (오류1: 폭 0 → 배율 음수 → 캔버스 arc 오류)", () => {
  it("폭·높이가 여백보다 작아도 배율은 음수가 아니다", () => {
    for (const [w, h] of [[0, 0], [0, 300], [10, 300], [800, 10], [47, 47]]) {
      expect(fitView(w, h, WORLD).scale).toBeGreaterThanOrEqual(0);
    }
  });

  it("작은 화면(40px)에서도 그릴 공간이 남는다 (여백이 화면을 다 먹지 않음)", () => {
    expect(fitView(40, 40, WORLD).scale).toBeGreaterThan(0);
  });
});
