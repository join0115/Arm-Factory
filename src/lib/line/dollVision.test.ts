import { describe, expect, it } from "vitest";
import { DEFAULT_CAMERA } from "../factory/vision";
import { type Defect, type DollKind, generateDoll } from "../crane/prizes";
import { DOLL_IMAGE_SIZE, LINE_CAMERA, captureDoll, inspectDoll, isCorrect } from "./dollVision";

const CLEAN = { ...DEFAULT_CAMERA, noise: 0, brightnessJitter: 0 };
const KINDS: DollKind[] = ["common", "uncommon", "rare"];
const DEFECTS: Defect[] = ["none", "eye", "tear"];

describe("captureDoll — 위를 보는 카메라가 인형을 찍음", () => {
  it("정사각형 RGB 이미지, 같은 난수면 같은 이미지, 다른 난수면 다른 잡음", () => {
    const d = { kind: "common" as const, defect: "none" as const };
    const a = captureDoll(d, 5);
    expect(a.image.width).toBe(DOLL_IMAGE_SIZE);
    expect(a.image.data).toHaveLength(DOLL_IMAGE_SIZE * DOLL_IMAGE_SIZE * 3);
    expect(captureDoll(d, 5).image.data).toEqual(a.image.data);
    expect(captureDoll(d, 6).image.data).not.toEqual(a.image.data);
  });
});

describe("inspectDoll — 이미지만 보고 종류·불량 판정", () => {
  it("입력은 이미지 하나뿐 (인형 정보는 판정에 들어가지 않음)", () => {
    expect(inspectDoll.length).toBe(1);
  });

  for (const kind of KINDS) {
    for (const defect of DEFECTS) {
      it(`잡음 0: ${kind} / ${defect} → 정답`, () => {
        const r = inspectDoll(captureDoll({ kind, defect }, 1, CLEAN).image);
        expect({ kind: r.kind, defect: r.defect }).toEqual({ kind, defect });
      });
    }
  }

  it(`통합 라인 카메라(잡음 ${LINE_CAMERA.noise}): 실제 비율(불량 20%)로 만든 인형 600개 정확도 ≥ 90%, 불량은 80% 이상 걸러 냄, 오판도 실제로 생김`, () => {
    let rng = 2026;
    let correct = 0, bad = 0, caught = 0;
    for (let i = 0; i < 600; i++) {
      const g = generateDoll(rng, i, 0, 0.2);
      const shot = captureDoll(g.doll, g.rng);
      rng = shot.rng;
      const r = inspectDoll(shot.image);
      if (isCorrect(g.doll, r)) correct++;
      if (g.doll.defect !== "none") {
        bad++;
        if (r.defect !== "none") caught++;
      }
    }
    expect(correct / 600).toBeGreaterThanOrEqual(0.9);
    expect(correct).toBeLessThan(600); // 주사위가 아니라 잡음에서 생긴 오판이 있어야 함 (설계 목표)
    expect(caught / bad).toBeGreaterThanOrEqual(0.8);
  });

  it("모양과 색이 안 맞으면(원 모양인데 네모의 분홍색) 판별 불가 → 종류 모름", () => {
    const { image } = captureDoll({ kind: "common", defect: "none" }, 1, CLEAN);
    const d = [...image.data];
    for (let i = 0; i < d.length; i += 3) {
      if (d[i] === 37 && d[i + 1] === 99 && d[i + 2] === 235) [d[i], d[i + 1], d[i + 2]] = [219, 39, 119];
    }
    const r = inspectDoll({ ...image, data: d });
    expect(r.kind).toBeNull();
    expect(r.defect).toBe("unknown");
  });

  it("빈 이미지·잡음뿐인 이미지 → 종류 모름, 불량 판정 불가 (예외 없음)", () => {
    const n = DOLL_IMAGE_SIZE * DOLL_IMAGE_SIZE * 3;
    const blank = { width: DOLL_IMAGE_SIZE, height: DOLL_IMAGE_SIZE, data: new Array(n).fill(30) };
    let s = 99;
    const noisy = {
      ...blank,
      data: blank.data.map(() => {
        s = (Math.imul(s, 1103515245) + 12345) >>> 0;
        return 30 + ((s >>> 16) % 21) - 10;
      }),
    };
    for (const img of [blank, noisy]) {
      const r = inspectDoll(img);
      expect(r.kind).toBeNull();
      expect(r.defect).toBe("unknown");
    }
  });

  it("isCorrect: 종류와 불량이 모두 맞아야 정답", () => {
    const base = { fill: 0, holes: 2, hue: 0, mask: [] };
    expect(isCorrect({ kind: "rare", defect: "eye" }, { ...base, kind: "rare", defect: "eye" })).toBe(true);
    expect(isCorrect({ kind: "rare", defect: "eye" }, { ...base, kind: "rare", defect: "none" })).toBe(false);
    expect(isCorrect({ kind: "rare", defect: "none" }, { ...base, kind: "common", defect: "none" })).toBe(false);
  });
});
