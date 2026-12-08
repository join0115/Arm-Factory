/**
 * 로봇 셀 공용 도구: 고정 위치 자세 + 고정 경로 (공장 라인·인형 정리에서 같이 씀)
 * 3주차 factory.ts 에서 옮겨 옴 (동작 그대로).
 */
import { type Joints, type Vec2, DEFAULT_ARM as ARM, PHI_DOWN, inverseKinematics, jointPositions } from "./kinematics";
import { type Compiled, type MotionType, DEFAULT_LIMITS, compileProgram, describeFailure, poseAt } from "./program";

/**
 * 그리퍼를 수직 아래로 target 에 두는 관절 각도: 두 해(팔꿈치 위/아래 굽힘) 중 **팔꿈치가 더 높은 해**.
 * '홈에 가까운 해'로 고르면 왼쪽 상자 위에서 팔이 바닥에 눕고 손목이 180° 접혔다 (3주차 스크린샷 2).
 */
export function solveDown(target: Vec2, name = "목표"): Joints {
  const sols = (["up", "down"] as const)
    .map((b) => inverseKinematics(ARM, { ...target, phi: PHI_DOWN }, b))
    .filter((r): r is { ok: true; q: Joints } => r.ok);
  if (sols.length === 0) throw new Error(`위치 '${name}' 에 그리퍼를 수직으로 둘 수 없어요`);
  const elbowY = (q: Joints) => jointPositions(ARM, q)[1].y;
  return sols.reduce((best, r) => (elbowY(r.q) > elbowY(best.q) ? r : best)).q;
}

/** from → to 한 구간 경로 (2주차 compileProgram: 바닥·관절 제한 미리 검사, 불가능하면 예외) */
export function planMove(from: Joints, to: Joints, motion: MotionType, speed = 100): Compiled {
  const points = [{ id: "cell", q: to, motion, speed, gripper: "open" as const }];
  const r = compileProgram(ARM, from, points, DEFAULT_LIMITS, false);
  if (!r.ok) throw new Error(`셀 경로를 만들 수 없어요: ${describeFailure(r, points)}`);
  return r.program;
}

/** 경로 끝 자세 */
export const endOf = (p: Compiled): Joints => poseAt(p, { seg: 0, t: p.segments[0].duration }).q;
