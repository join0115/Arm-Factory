/**
 * 캔버스 그리기 공용 함수: 인형 · 크레인 기계 · 집게 · 로봇팔 (/crane 과 /line 이 같이 씀)
 * S(x, y) = 월드 좌표(m) → 화면 좌표. 위치를 옮겨 그리려면 S 에 더해서 넘긴다.
 */
import { DEFAULT_ARM as ARM, type Joints, forwardKinematics, jointPositions } from "@/lib/robotics/kinematics";
import { type CraneState, DEFAULT_CRANE as C } from "@/lib/crane/crane";
import { type Defect, type DollKind, PRIZES } from "@/lib/crane/prizes";
import { DOLL_SHAPE } from "@/lib/line/dollVision";
import { pitMapPoint, pitMapRange } from "@/lib/crane/input";

export type ToScreen = (x: number, y: number) => { x: number; y: number };

export const CABINET = { left: 0.355, right: 1.12, top: 0.58 };
const PARTITION_X = C.exitX + C.exitW / 2; // 출구와 인형 더미 사이 칸막이

/**
 * 단순 도형 캐릭터: 동글이(원)·네모네(둥근 네모)·반짝별(별) + 눈 두 개.
 * 불량: 눈 빠짐 = 오른쪽 눈 없음, 찢김 = 테두리를 물어뜯은 자국 (카메라 모양 규칙 DOLL_SHAPE 와 같음)
 */
export function drawDoll(
  ctx: CanvasRenderingContext2D,
  kind: DollKind,
  defect: Defect,
  x: number,
  y: number,
  size: number,
  color: string,
  eye: string,
) {
  const r = size / 2;
  const shape = PRIZES[kind].shape;
  ctx.save();
  if (defect === "tear") {
    const [bu, bv] = DOLL_SHAPE.tear.at[shape];
    ctx.beginPath();
    ctx.rect(x - size, y - size, size * 2, size * 2);
    ctx.arc(x + bu * size, y + bv * size, DOLL_SHAPE.tear.r * size, 0, 2 * Math.PI);
    ctx.clip("evenodd");
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  if (shape === "circle") {
    ctx.arc(x, y, r, 0, 2 * Math.PI);
  } else if (shape === "square") {
    ctx.roundRect(x - r, y - r, size, size, size * DOLL_SHAPE.squareCorner);
  } else {
    const st = DOLL_SHAPE.star;
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = (i % 2 === 0 ? st.outer : st.inner) * size;
      ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a) + st.shiftY * size);
    }
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = eye;
  const e = DOLL_SHAPE.eye;
  const er = Math.max(1.2, size * e.r);
  for (const s of defect === "eye" ? [-1] : [-1, 1]) {
    ctx.beginPath();
    ctx.arc(x + s * size * e.dx, y + size * e.dy, er, 0, 2 * Math.PI);
    ctx.fill();
  }
}

/** 유리 기계: 몸체·칸막이·레일·"출구" 글자 */
export function drawCabinet(
  ctx: CanvasRenderingContext2D,
  S: ToScreen,
  c: { glass: string; frame: string; rail: string; text: string },
) {
  const ctl = S(CABINET.left, CABINET.top), cbr = S(CABINET.right, 0);
  ctx.fillStyle = c.glass;
  ctx.fillRect(ctl.x, ctl.y, cbr.x - ctl.x, cbr.y - ctl.y);
  ctx.strokeStyle = c.frame;
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(ctl.x, S(CABINET.left, 0.05).y); // 왼쪽 벽 아래는 출구 구멍
  ctx.lineTo(ctl.x, ctl.y);
  ctx.lineTo(cbr.x, ctl.y);
  ctx.lineTo(cbr.x, cbr.y);
  ctx.lineTo(S(PARTITION_X, 0).x, cbr.y);
  ctx.stroke();
  const pt = S(PARTITION_X, 0.09), pb = S(PARTITION_X, 0);
  ctx.beginPath();
  ctx.moveTo(pt.x, pt.y);
  ctx.lineTo(pb.x, pb.y);
  ctx.stroke();
  const r0 = S(C.railMin - 0.03, C.railY), r1 = S(C.railMax + 0.03, C.railY);
  ctx.strokeStyle = c.rail;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(r0.x, r0.y);
  ctx.lineTo(r1.x, r1.y);
  ctx.stroke();
  ctx.fillStyle = c.text;
  ctx.textAlign = "center";
  ctx.fillText("출구", S(C.exitX, 0).x, S(C.exitX, 0).y + 16);
}

/** 크레인: 대차 · 줄 · 집게. held(x, y) 로 잡은 인형을 집게 사이에 그림 */
export function drawClaw(
  ctx: CanvasRenderingContext2D,
  S: ToScreen,
  px: (m: number) => number,
  crane: CraneState,
  c: { metal: string },
  held: (x: number, y: number) => void,
) {
  const L = C.railY - crane.clawY;
  const clawX = crane.x + L * Math.sin(crane.theta);
  const clawY = C.railY - L * Math.cos(crane.theta);
  const trolley = S(crane.x, C.railY);
  ctx.fillStyle = c.metal;
  ctx.fillRect(trolley.x - 14, trolley.y - 6, 28, 12);
  const tip = S(clawX, clawY);
  const top = S(clawX, clawY + 0.045);
  ctx.strokeStyle = c.metal;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(trolley.x, trolley.y + 6);
  ctx.lineTo(top.x, top.y);
  ctx.stroke();
  if (crane.held) held(clawX, clawY);
  const closing = crane.phase === "close" ? crane.timer / C.closeTime : 0;
  const closed = crane.phase === "lift" || crane.phase === "carry" ? 1 : closing;
  const spread = px(0.045) * (1 - closed) + px((crane.held?.w ?? 0.02) / 2 + 0.004) * closed;
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.fillStyle = c.metal;
  ctx.fillRect(top.x - 9, top.y - 4, 18, 7);
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(top.x + s * 6, top.y + 2);
    ctx.lineTo(top.x + s * spread, top.y + (tip.y - top.y) * 0.55);
    ctx.lineTo(top.x + s * spread * 0.55, tip.y);
    ctx.stroke();
  }
}

/** 3관절 로봇팔 + 그리퍼. heldWidth: 든 인형 폭(m, 없으면 null), held(x, y): 든 인형 그리기 */
export function drawArm(
  ctx: CanvasRenderingContext2D,
  S: ToScreen,
  px: (m: number) => number,
  q: Joints,
  gripper: "open" | "closed",
  heldWidth: number | null,
  c: { joint: string; link: string[]; bg: string },
  held: (x: number, y: number) => void,
) {
  const o = S(0, 0);
  ctx.fillStyle = c.joint;
  ctx.fillRect(o.x - 24, o.y - 4, 48, 12);
  const pts = jointPositions(ARM, q).map((p) => S(p.x, p.y));
  const widths = [14, 10, 7];
  ctx.lineCap = "round";
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = c.link[i];
    ctx.lineWidth = widths[i];
    ctx.beginPath();
    ctx.moveTo(pts[i].x, pts[i].y);
    ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
    ctx.stroke();
  }
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = c.bg;
    ctx.strokeStyle = c.joint;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, [10, 8, 6][i], 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
  const pose = forwardKinematics(ARM, q);
  if (heldWidth !== null) held(pose.x, pose.y);
  const end = pts[3];
  const half = px(heldWidth ?? 0.06) / 2;
  const gs = gripper === "open" ? half + 7 : half + 2;
  ctx.strokeStyle = c.joint;
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (const s of [1, -1]) {
    ctx.moveTo(end.x, end.y - half * 0.6);
    ctx.lineTo(end.x + s * gs, end.y - half * 0.6);
    ctx.lineTo(end.x + s * gs, end.y + half);
  }
  ctx.stroke();
}

/**
 * 위에서 본 지도 (2D 보기 전용): 옆모습에서는 안 보이는 앞뒤(z)를 보여 줌. 아래쪽이 앞.
 * 더미 테두리 · 출구 · 인형(원) · 집게 끝(십자)
 */
export function drawPitMap(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number },
  crane: CraneState,
  kindOf: (id: number) => DollKind,
  c: { bg: string; frame: string; text: string; metal: string; doll: Record<DollKind, string> },
) {
  const P = (x: number, z: number) => pitMapPoint(rect, x, z);
  const r = pitMapRange();
  const sx = rect.w / (r.x1 - r.x0);
  ctx.save();
  ctx.fillStyle = c.bg;
  ctx.strokeStyle = c.frame;
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.92;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.globalAlpha = 1;
  ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
  // 더미 바닥 (점선)
  const a = P(C.pitMin, -C.pitHalfDepth), b = P(C.pitMax, C.pitHalfDepth);
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.setLineDash([]);
  // 출구 (exitW × exitW)
  const e0 = P(C.exitX - C.exitW / 2, C.exitZ - C.exitW / 2), e1 = P(C.exitX + C.exitW / 2, C.exitZ + C.exitW / 2);
  ctx.fillStyle = c.frame;
  ctx.globalAlpha = 0.35;
  ctx.fillRect(e0.x, e0.y, e1.x - e0.x, e1.y - e0.y);
  ctx.globalAlpha = 1;
  // 인형
  for (const it of crane.pit) {
    const p = P(it.x, it.z);
    ctx.fillStyle = c.doll[kindOf(it.id)];
    ctx.beginPath();
    ctx.arc(p.x, p.y, (it.w / 2) * sx, 0, 2 * Math.PI);
    ctx.fill();
  }
  // 집게 끝 (흔들림 포함)
  const L = C.railY - crane.clawY;
  const t = P(crane.x + L * Math.sin(crane.theta), crane.z + L * Math.sin(crane.thetaZ));
  ctx.strokeStyle = c.metal;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(t.x - 7, t.y);
  ctx.lineTo(t.x + 7, t.y);
  ctx.moveTo(t.x, t.y - 7);
  ctx.lineTo(t.x, t.y + 7);
  ctx.stroke();
  ctx.fillStyle = c.text;
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("위에서 본 모습 · 아래가 앞", rect.x + 4, rect.y + rect.h + 13);
  ctx.restore();
}
