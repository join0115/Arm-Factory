/**
 * 인형 카메라 — 위를 보는 카메라가 로봇이 들고 온 인형을 찍고, **이미지만 보고** 종류와 불량을 판정한다.
 *
 * 촬영(captureDoll): 어두운 배경 위 인형. 눈은 배경과 거의 같은 어두운 색이라 "인형 안의 구멍"으로 보인다.
 *   카메라 거리는 고정 → 실제 크기 비율 유지(동글이가 가장 큼). 조명 흔들림·픽셀 잡음은 공장 카메라와 같다.
 * 판정(inspectDoll): segment(물체 찾기, 공장과 공용) → 채움률·구멍 수·색상 → 종류·불량.
 */
import { rand } from "../factory/line";
import { DEFAULT_CAMERA, type CameraConfig, type Image, hueDistance, segment } from "../factory/vision";
import { type Defect, type DollKind, PRIZES } from "../crane/prizes";

export const DOLL_IMAGE_SIZE = 48;
/**
 * 통합 라인 카메라: 잡음 32. 측정(인형 2000개, 불량 20%):
 *   잡음 25 이하 정확도 100% (오판이 전혀 없음) · 30 → 99.3% · 32 → 96.7% · 34 → 89.3% · 40 → 51.9%
 *   오판은 거의 모두 "정상을 불량으로 버림"(잡음이 가짜 구멍을 만듦), 불량 유출은 잡음 50 에서도 0%.
 *   → 가끔 실제 오판이 보이면서 정확도 90% 이상인 32.
 */
export const LINE_CAMERA: CameraConfig = { ...DEFAULT_CAMERA, noise: 32 };

// ── 인형 모양 (크기 1 기준, 중심 원점, y 아래로 +) — 화면 그림(drawDoll)도 같은 값을 씀 ──
export const DOLL_SHAPE = {
  eye: { dx: 0.17, dy: -0.04, r: 0.07 }, // 눈 두 개: 중심 ±dx, 높이 dy, 반지름 r
  squareCorner: 0.22,
  star: { outer: 0.56, inner: 0.25, shiftY: 0.04 },
  // 찢김: 테두리의 정해진 곳을 동그랗게 물어뜯은 자국 (원·네모는 오른쪽 위, 별은 오른쪽 꼭짓점).
  //   눈(반지름 0.07)과 자국(반지름 0.14)이 겹치지 않게 모두 눈에서 0.21 이상 떨어짐
  tear: { r: 0.14, at: { circle: [0.383, -0.321], square: [0.5, -0.3], star: [0.42, -0.12] } },
} as const;

/** 인형 색상(도) — 화면 색 #2563eb · #db2777 · #d97706 의 색상값 */
export const DOLL_HUE: Record<DollKind, number> = { common: 221, uncommon: 330, rare: 32 };
const DOLL_RGB: Record<DollKind, [number, number, number]> = {
  common: [37, 99, 235],
  uncommon: [219, 39, 119],
  rare: [217, 119, 6],
};
const BG_RGB: [number, number, number] = [26, 28, 34]; // 카메라 배경 (어두움)
const EYE_RGB: [number, number, number] = [22, 24, 29]; // 눈 (배경과 거의 같음 → 구멍으로 보임)
const DOLL_FRAC = 0.6; // 가장 큰 인형(동글이) 폭 = 이미지 폭의 60%

const STAR_POLY = Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5;
  const r = i % 2 === 0 ? DOLL_SHAPE.star.outer : DOLL_SHAPE.star.inner;
  return [r * Math.cos(a), r * Math.sin(a) + DOLL_SHAPE.star.shiftY] as const;
});

function inPolygon(u: number, v: number, poly: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 크기 1 좌표의 한 점이 인형의 어디인지: 0 바깥 · 1 몸통 · 2 눈 */
export function dollPixel(kind: DollKind, defect: Defect, u: number, v: number): 0 | 1 | 2 {
  const shape = PRIZES[kind].shape;
  let body: boolean;
  if (shape === "circle") body = u * u + v * v <= 0.25;
  else if (shape === "square") {
    const c = DOLL_SHAPE.squareCorner;
    const qx = Math.max(Math.abs(u) - (0.5 - c), 0);
    const qy = Math.max(Math.abs(v) - (0.5 - c), 0);
    body = Math.abs(u) <= 0.5 && Math.abs(v) <= 0.5 && qx * qx + qy * qy <= c * c;
  } else body = inPolygon(u, v, STAR_POLY);
  if (!body) return 0;
  if (defect === "tear") {
    const [bx, by] = DOLL_SHAPE.tear.at[shape];
    if ((u - bx) ** 2 + (v - by) ** 2 <= DOLL_SHAPE.tear.r ** 2) return 0;
  }
  const e = DOLL_SHAPE.eye;
  for (const side of defect === "eye" ? [-1] : [-1, 1]) {
    if ((u - side * e.dx) ** 2 + (v - e.dy) ** 2 <= e.r * e.r) return 2;
  }
  return 1;
}

export function captureDoll(
  doll: { kind: DollKind; defect: Defect },
  rng: number,
  cam: CameraConfig = LINE_CAMERA,
): { image: Image; rng: number } {
  let r = rng;
  const next = () => {
    const [v, s] = rand(r);
    r = s;
    return v;
  };
  const N = DOLL_IMAGE_SIZE;
  const size = (PRIZES[doll.kind].w / PRIZES.common.w) * DOLL_FRAC * N; // 인형 폭 (픽셀)
  const brightness = cam.fixedBrightness ?? 1 + (next() * 2 - 1) * cam.brightnessJitter;
  const data: number[] = [];
  for (let py = 0; py < N; py++) {
    for (let px = 0; px < N; px++) {
      const k = dollPixel(doll.kind, doll.defect, (px + 0.5 - N / 2) / size, (py + 0.5 - N / 2) / size);
      const base = k === 1 ? DOLL_RGB[doll.kind] : k === 2 ? EYE_RGB : BG_RGB;
      for (let c = 0; c < 3; c++) {
        const n = cam.noise === 0 ? 0 : (next() + next() + next() - 1.5) * 2 * cam.noise;
        data.push(Math.max(0, Math.min(255, Math.round(base[c] * brightness + n))));
      }
    }
  }
  return { image: { width: N, height: N, data }, rng: r };
}

// ── 특징값 ──

export interface DollFeatures {
  fill: number; // 몸통 픽셀 ÷ 감싸는 사각형
  holes: number; // 인형 안에 갇힌 배경 조각 수 (눈)
  asym: number; // 좌우 비대칭: 감싸는 사각형 가운데 세로줄로 접었을 때 안 겹치는 몸통 픽셀 비율
  hue: number;
  mask: boolean[];
}

const MIN_THRESHOLD = 60;

function rgbToHue(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** 이미지 → 특징값 (물체가 안 보이면 null) */
export function dollFeatures(image: Image, minHole = 2): DollFeatures | null {
  const s = segment(image, MIN_THRESHOLD);
  if (!s) return null;
  const W = image.width;
  const bw = s.maxX - s.minX + 1, bh = s.maxY - s.minY + 1;
  // 구멍: 경계 상자(+1칸 테두리) 안에서 몸통이 아닌 픽셀끼리 묶고, 상자 테두리에 닿지 않은 조각만 구멍
  const gw = bw + 2, gh = bh + 2;
  const free = (gx: number, gy: number) => {
    const x = s.minX - 1 + gx, y = s.minY - 1 + gy;
    if (x < s.minX || x > s.maxX || y < s.minY || y > s.maxY) return true;
    return !s.blob[y * W + x];
  };
  const seen = new Uint8Array(gw * gh);
  let holes = 0;
  for (let start = 0; start < gw * gh; start++) {
    const sx = start % gw, sy = (start - sx) / gw;
    if (seen[start] || !free(sx, sy)) continue;
    let size = 0, touchesEdge = false;
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      const x = k % gw, y = (k - x) / gw;
      size++;
      if (x === 0 || y === 0 || x === gw - 1 || y === gh - 1) touchesEdge = true;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const n = ny * gw + nx;
        if (!seen[n] && free(nx, ny)) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    if (!touchesEdge && size >= minHole) holes++;
  }
  let unmatched = 0;
  for (let y = s.minY; y <= s.maxY; y++) {
    for (let x = s.minX; x <= s.maxX; x++) {
      if (s.blob[y * W + x] && !s.blob[y * W + (s.minX + s.maxX - x)]) unmatched++;
    }
  }
  return { fill: s.count / (bw * bh), holes, asym: unmatched / s.count, hue: rgbToHue(...s.meanRgb), mask: s.blob };
}

// ── 판정 ──
/**
 * 기준값 근거 (48×48, 인형 종류·불량 9가지 × 200장, 잡음 0·10·30 측정 → 두 분포 사이 가운데):
 *   채움률  별 0.547~0.644 | 원 0.742~0.810 | 네모 0.892~0.962  → 경계 0.69, 0.85
 *   구멍 수  정상·찢김 2 | 눈 빠짐 1                                → 2 가 아니면 눈 빠짐
 *   비대칭  정상 0.000 | 찢김 0.030~0.299 (눈 2개일 때만 봄)        → 0.015 넘으면 찢김
 *   색상    판정한 종류의 색에서 25° 넘게 다르면 판별 불가 (모양·색이 안 맞음)
 */
export const DOLL_INSPECT = { starMax: 0.69, circleMax: 0.85, asymMax: 0.015, hueTolerance: 25 } as const;

export interface DollInspection extends DollFeatures {
  kind: DollKind | null;
  defect: Defect | "unknown";
}

export function inspectDoll(image: Image): DollInspection {
  const f = dollFeatures(image);
  if (!f) return { kind: null, defect: "unknown", fill: 0, holes: 0, asym: 0, hue: 0, mask: [] };
  const c = DOLL_INSPECT;
  const kind: DollKind = f.fill < c.starMax ? "rare" : f.fill < c.circleMax ? "common" : "uncommon";
  if (hueDistance(f.hue, DOLL_HUE[kind]) > c.hueTolerance) return { ...f, kind: null, defect: "unknown" };
  const defect: Defect = f.holes !== 2 ? "eye" : f.asym > c.asymMax ? "tear" : "none";
  return { ...f, kind, defect };
}

export function isCorrect(truth: { kind: DollKind; defect: Defect }, r: { kind: DollKind | null; defect: Defect | "unknown" }) {
  return r.kind === truth.kind && r.defect === truth.defect;
}
