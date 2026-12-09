/**
 * 비전 검사 — 가상 카메라가 찍은 작은 이미지를 실제로 분석해 정상/깨짐/색 불량을 판정한다.
 *
 * 촬영(captureImage): 32×32 RGB. 어두운 벨트 위에 20×20 부품, 깨진 모서리는 삼각형으로 빠짐.
 *   실제 카메라처럼 조명 밝기 흔들림(±15%)과 픽셀 잡음을 섞는다.
 * 검사(inspect): **이미지만** 받는다 (부품의 정답 정보는 입력에 없음).
 *   1) 테두리 픽셀 평균 = 배경색 (조명이 바뀌어도 그 장면의 배경에 맞춰짐)
 *   2) 배경과 색 거리가 먼 픽셀 중 **서로 붙어 있는 가장 큰 덩어리** = 부품 (덩어리 분석)
 *      — 떨어진 잡음 픽셀 하나가 감싸는 사각형을 늘려 정상을 '깨짐'으로 오판하던 문제 (잡음 20 에서 정확도 10%) 해결
 *   3) 채움률 = 부품 픽셀 수 / 부품을 감싸는 사각형 넓이 → 모서리가 빠지면 줄어듦 (카메라 거리 보정 불필요)
 *   4) 부품 픽셀 평균색의 색상(hue) → 기준 색에서 멀면 색 불량 (색상은 밝기에 거의 안 변함)
 */
import { DEFAULT_LINE, type Part } from "./line";

export const IMAGE_SIZE = 32;
export const PART_PX = 20; // 이미지 속 부품 한 변 (픽셀)
const OFFSET = (IMAGE_SIZE - PART_PX) / 2;
const BELT_RGB: [number, number, number] = [58, 62, 70];
const MIN_LINE = 3; // 부품 경계로 인정할 한 줄의 최소 픽셀 수

export interface Image {
  width: number;
  height: number;
  data: number[]; // RGB 순서, 0~255 정수
}

export interface CameraConfig {
  noise: number; // 픽셀 잡음 크기 (표준편차, 0~255 단위)
  brightnessJitter: number; // 조명 밝기 흔들림 (0.15 = ±15%)
  fixedBrightness?: number; // 테스트용: 밝기를 이 값으로 고정
}

export const DEFAULT_CAMERA: CameraConfig = { noise: 10, brightnessJitter: 0.15 };

export interface InspectConfig {
  refHue: number; // 정상 부품의 기준 색상
  hueTolerance: number; // 이보다 색상이 멀면 색 불량 (도)
  fillMin: number; // 채움률이 이보다 낮으면 깨짐
  maskThreshold: number; // 부품 픽셀 기준값의 최솟값 (실제 기준은 오츠로 이미지마다 자동, 이보다 낮아지지는 않음)
}

/**
 * 기준값 근거: 정상 부품은 색상 ±6°, 색 불량은 35° 이상 → 그 사이 20°.
 * 깨짐은 가장 작아도 면적 8% 손실(채움률 ≤ 0.92), 정상은 1.0 → 그 사이 0.955.
 */
export const DEFAULT_INSPECT: InspectConfig = {
  refHue: DEFAULT_LINE.hue,
  hueTolerance: 20,
  fillMin: 0.955,
  maskThreshold: 60,
};

export type Verdict = "ok" | "chipped" | "color";

export interface InspectResult {
  verdict: Verdict;
  fill: number; // 채움률 (0~1)
  hue: number; // 부품 평균 색상 (도)
  pixels: number; // 부품으로 본 픽셀 수
  mask: boolean[]; // 부품으로 본 픽셀 (화면에 겹쳐 보여주기용)
}

// ── 난수 (line.ts 와 같은 mulberry32) ──────────────

function rand(state: number): [number, number] {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}

// ── 색 변환 ────────────────────────────────────

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function rgbToHue(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** 원형 색상 차이 (짧은 쪽, 0~180) */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// ── 촬영 ──────────────────────────────────────

/** 픽셀 중심이 부품 안에 있는지 (깨진 모서리 삼각형은 제외) */
function insidePart(px: number, py: number, chip: Part["chip"]): boolean {
  const x = px + 0.5 - OFFSET;
  const y = py + 0.5 - OFFSET;
  if (x < 0 || y < 0 || x >= PART_PX || y >= PART_PX) return false;
  if (!chip) return true;
  // 모서리 번호: 0 왼쪽 위, 1 오른쪽 위, 2 오른쪽 아래, 3 왼쪽 아래 → 그 모서리에서 잰 거리
  const u = chip.corner === 1 || chip.corner === 2 ? PART_PX - x : x;
  const v = chip.corner === 2 || chip.corner === 3 ? PART_PX - y : y;
  return u + v >= chip.size * PART_PX;
}

export function captureImage(
  part: Part,
  rng: number,
  cam: CameraConfig = DEFAULT_CAMERA,
): { image: Image; rng: number } {
  let r = rng;
  const next = () => {
    const [v, s] = rand(r);
    r = s;
    return v;
  };
  const brightness = cam.fixedBrightness ?? 1 + (next() * 2 - 1) * cam.brightnessJitter;
  const partRgb = hslToRgb(part.hue, 0.65, 0.5);
  const data: number[] = [];
  for (let py = 0; py < IMAGE_SIZE; py++) {
    for (let px = 0; px < IMAGE_SIZE; px++) {
      const base = insidePart(px, py, part.chip) ? partRgb : BELT_RGB;
      for (let c = 0; c < 3; c++) {
        // 균등 난수 3개의 합 → 종 모양 잡음 (표준편차 ≈ noise)
        const n = cam.noise === 0 ? 0 : (next() + next() + next() - 1.5) * 2 * cam.noise;
        data.push(Math.max(0, Math.min(255, Math.round(base[c] * brightness + n))));
      }
    }
  }
  return { image: { width: IMAGE_SIZE, height: IMAGE_SIZE, data }, rng: r };
}

// ── 검사 ──────────────────────────────────────

/**
 * 오츠 방법: 값들을 두 무리(배경 / 부품)로 나눌 때, 두 무리 사이의 분산이 가장 커지는 기준값.
 * 잡음이 세지면 배경 무리가 넓게 퍼지므로 기준도 자동으로 올라간다.
 */
export function otsuThreshold(values: number[]): number {
  const BINS = 256;
  const max = Math.max(...values, 1);
  const hist = new Array(BINS).fill(0);
  for (const v of values) hist[Math.min(BINS - 1, Math.floor((v / max) * BINS))]++;
  const total = values.length;
  let sumAll = 0;
  for (let b = 0; b < BINS; b++) sumAll += b * hist[b];
  let wB = 0, sumB = 0, best = 0, bestVar = -1;
  for (let b = 0; b < BINS; b++) {
    wB += hist[b];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += b * hist[b];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > bestVar) {
      bestVar = between;
      best = b;
    }
  }
  return ((best + 1) / BINS) * max; // 이 칸의 위쪽 경계
}

/** 분할 결과: 물체로 본 픽셀(경계 안의 가장 큰 덩어리), 경계, 픽셀 수, 평균색 */
export interface Segmented {
  blob: boolean[]; // 물체로 본 픽셀 (W*H, 화면 윤곽 표시에도 씀)
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  count: number;
  meanRgb: [number, number, number];
}

/**
 * 물체 찾기 (공장 부품·인형 카메라 공용): 배경 추정 → 오츠 기준(최소 minThreshold) → 가장 큰 덩어리 → 행·열 투영 경계.
 * 물체가 안 보이면 null.
 */
export function segment(image: Image, minThreshold: number): Segmented | null {
  const { width: W, height: H, data } = image;
  const at = (x: number, y: number) => (y * W + x) * 3;

  // 1) 배경색: 테두리 한 줄의 평균
  const bg = [0, 0, 0];
  let nb = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (x !== 0 && y !== 0 && x !== W - 1 && y !== H - 1) continue;
      const i = at(x, y);
      for (let c = 0; c < 3; c++) bg[c] += data[i + c];
      nb++;
    }
  }
  for (let c = 0; c < 3; c++) bg[c] /= nb;

  // 2-a) 배경과 다른 픽셀 후보. 기준값은 이미지마다 오츠 방법으로 자동 결정 (고정 60 이면 잡음 30 에서
  //      배경의 약 1/4 이 기준을 넘어 부품과 한 덩어리가 됨 → 정확도 10%)
  const dist = new Array<number>(W * H);
  for (let k = 0; k < W * H; k++) {
    const i = k * 3;
    dist[k] = Math.hypot(data[i] - bg[0], data[i + 1] - bg[1], data[i + 2] - bg[2]);
  }
  const threshold = Math.max(minThreshold, otsuThreshold(dist));
  const candidate = dist.map((d) => d > threshold);

  // 2-b) 덩어리 분석: 상하좌우로 붙은 후보끼리 묶고 가장 큰 덩어리만 부품으로
  const label = new Int32Array(W * H).fill(-1);
  let best: number[] = [];
  for (let start = 0; start < W * H; start++) {
    if (!candidate[start] || label[start] !== -1) continue;
    const blob: number[] = [];
    const stack = [start];
    label[start] = start;
    while (stack.length) {
      const k = stack.pop()!;
      blob.push(k);
      const x = k % W;
      const y = (k - x) / W;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (candidate[n] && label[n] === -1) {
          label[n] = start;
          stack.push(n);
        }
      }
    }
    if (blob.length > best.length) best = blob;
  }

  const blobMask: boolean[] = new Array(W * H).fill(false);
  for (const k of best) blobMask[k] = true;

  // 2-c) 행·열 투영으로 부품 경계: 부품 픽셀이 MIN_LINE 개 이상인 줄만 인정
  //      — 가장자리에 붙은 잡음(한 줄에 1~2개)이 감싸는 사각형을 한 줄 늘려 채움률을 떨어뜨리던 문제 해결.
  //        깨진 모서리 쪽 줄도 최소 8개(한 변 20 - 잘린 길이 12)는 남아 그대로 인정된다.
  const rows = new Array(H).fill(0);
  const cols = new Array(W).fill(0);
  for (const k of best) {
    const x = k % W;
    rows[(k - x) / W]++;
    cols[x]++;
  }
  const solid = (n: number) => n >= MIN_LINE;
  const minY = rows.findIndex(solid);
  const maxY = H - 1 - [...rows].reverse().findIndex(solid);
  const minX = cols.findIndex(solid);
  const maxX = W - 1 - [...cols].reverse().findIndex(solid);
  if (minY < 0 || minX < 0) return null;

  const mask: boolean[] = new Array(W * H).fill(false);
  let count = 0;
  const sum = [0, 0, 0];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!blobMask[y * W + x]) continue;
      mask[y * W + x] = true;
      count++;
      for (let c = 0; c < 3; c++) sum[c] += data[at(x, y) + c];
    }
  }
  return { blob: mask, minX, maxX, minY, maxY, count, meanRgb: [sum[0] / count, sum[1] / count, sum[2] / count] };
}

export function inspect(image: Image, cfg: InspectConfig = DEFAULT_INSPECT): InspectResult {
  const s = segment(image, cfg.maskThreshold);
  if (!s) {
    // 아무것도 안 보이면 불량 취급
    return { verdict: "chipped", fill: 0, hue: 0, pixels: 0, mask: new Array(image.width * image.height).fill(false) };
  }
  // 3) 채움률, 4) 색상
  const fill = s.count / ((s.maxX - s.minX + 1) * (s.maxY - s.minY + 1));
  const hue = rgbToHue(s.meanRgb[0], s.meanRgb[1], s.meanRgb[2]);
  const verdict: Verdict =
    fill < cfg.fillMin ? "chipped" : hueDistance(hue, cfg.refHue) > cfg.hueTolerance ? "color" : "ok";
  return { verdict, fill, hue, pixels: s.count, mask: s.blob };
}
