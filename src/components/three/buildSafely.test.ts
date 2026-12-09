import { describe, expect, it } from "vitest";
import { buildSafely } from "./buildSafely";

describe("장면 만들기가 실패하면 이미 만든 무대(렌더러)를 정리", () => {
  it("성공: 장면 부품을 돌려주고 무대는 그대로", () => {
    let disposed = 0;
    const stage = { scene: "S", dispose: () => disposed++ };
    expect(buildSafely(stage, (s) => `parts of ${s}`)).toBe("parts of S");
    expect(disposed).toBe(0);
  });

  it("실패: 무대를 한 번 정리하고 오류는 그대로 던짐 (→ 2D로)", () => {
    let disposed = 0;
    const stage = { scene: "S", dispose: () => disposed++ };
    expect(() =>
      buildSafely(stage, () => {
        throw new Error("모형 실패");
      }),
    ).toThrow("모형 실패");
    expect(disposed).toBe(1);
  });
});
