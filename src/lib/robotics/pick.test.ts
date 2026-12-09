import { describe, expect, it } from "vitest";
import { rayToPlaneZ0 } from "./pick";

describe("rayToPlaneZ0 — 마우스 광선이 팔이 움직이는 평면(z = 0)과 만나는 점", () => {
  it("정면에서 똑바로 → 바로 앞 점", () => {
    const p = rayToPlaneZ0([0, 0, 1], [0, 0, -1])!;
    expect(p.x).toBeCloseTo(0, 12);
    expect(p.y).toBeCloseTo(0, 12);
  });

  it("비스듬한 광선 → 평면까지 간 만큼 옆으로", () => {
    const p = rayToPlaneZ0([0.2, 0.3, 1], [0.1, 0, -1])!;
    expect(p.x).toBeCloseTo(0.3, 12);
    expect(p.y).toBeCloseTo(0.3, 12);
  });

  it("방향 길이와 상관없음 (정규화 안 된 방향)", () => {
    const p = rayToPlaneZ0([0.1, 0.5, 2], [0, -1, -4])!;
    expect(p.x).toBeCloseTo(0.1, 12);
    expect(p.y).toBeCloseTo(0, 12);
  });

  it("평면과 (거의) 평행 → null (옆에서 볼 때 끌기 무시)", () => {
    expect(rayToPlaneZ0([0, 0.2, 1], [1, 0, 0])).toBeNull();
    expect(rayToPlaneZ0([0, 0.2, 1], [1, 0, 1e-7])).toBeNull();
  });

  it("평면이 카메라 뒤쪽 → null", () => {
    expect(rayToPlaneZ0([0, 0, 1], [0, 0, 1])).toBeNull();
    expect(rayToPlaneZ0([0, 0, -1], [0, 0, -1])).toBeNull();
  });
});
