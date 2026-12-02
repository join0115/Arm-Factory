import { it } from "vitest";
import { DEFAULT_ARM, PHI_DOWN, deg, toDeg, jointDistance, forwardKinematics, normalizeAngle, jointPositions,
  inverseKinematicsFixedOrientation, type Joints, type ArmConfig } from "../src/lib/robotics/kinematics";
import { MotionController } from "../src/lib/robotics/motion";
const DT = 1 / 60;
let OPT: object = {};
function run(A: ArmConfig, name: string, path: {x:number;y:number}[]) {
  let q0: Joints = [deg(70), deg(-100), deg(-60)];
  { const w = new MotionController(A, q0); for (let k = 0; k < 600; k++) { w.setTarget(path[0], PHI_DOWN, OPT); w.tick(DT); } q0 = w.q; } // 시작점에 먼저 정착
  const mc = new MotionController(A, q0);
  let prev = mc.q, maxStep = 0, maxTilt = 0, flips = 0, maxLag = 0, minY = 9, fails = 0;
  const frames = path; // 드래그 구간
  frames.forEach((t, i) => {
    const before = Math.sign(mc.goal[1]);
    if (!mc.setTarget(t, PHI_DOWN, OPT).ok) fails++;
    if (Math.sign(mc.goal[1]) !== before) flips++;
    const q = mc.tick(DT);
    maxStep = Math.max(maxStep, jointDistance(q, prev)); prev = q;
    const p = forwardKinematics(A, q); const tilt = Math.abs(normalizeAngle(p.phi - PHI_DOWN));
    minY = Math.min(minY, ...jointPositions(A, q).slice(1).map(v => v.y));
    if (i < path.length) { maxTilt = Math.max(maxTilt, tilt); maxLag = Math.max(maxLag, Math.hypot(p.x-t.x,p.y-t.y)); }
  });
  const t = path[path.length-1];
  mc.settle(t, PHI_DOWN); // 마우스를 놓음
  for (let k = 0; k < 180; k++) { const q = mc.tick(DT); maxStep = Math.max(maxStep, jointDistance(q, prev)); prev = q; minY = Math.min(minY, ...jointPositions(A, q).slice(1).map(v => v.y)); }
  const p = forwardKinematics(A, mc.q);
  console.log(`${name.padEnd(9)}| 실패 ${fails} | 프레임 최대이동 ${toDeg(maxStep).toFixed(1)}° | 팔꿈치 전환 ${flips} | 최대기울기 ${toDeg(maxTilt).toFixed(0)}° | 최대지연 ${(maxLag*1000).toFixed(0)}mm | 최저 관절높이 ${(minY*1000).toFixed(0)}mm | 정착 오차 ${(Math.hypot(p.x-t.x,p.y-t.y)*1000).toFixed(1)}mm, 기울기 ${toDeg(Math.abs(normalizeAngle(p.phi-PHI_DOWN))).toFixed(1)}°`);
}
it("sim3", () => {
  const N = 180;
  const A: ArmConfig = DEFAULT_ARM;
  for (const [tw, fp] of [[6,1]]) {
    OPT = { tiltWeight: tw, flipPenalty: fp };
    console.log(`--- tiltWeight ${tw}, flipPenalty ${fp}`);
    for (const y of [0.05, 0.15, 0.3]) {
      run(A, `←y=${y}`, Array.from({length: N+1}, (_, i) => ({ x: 0.45 - 0.9*i/N, y })));
      run(A, `→y=${y}`, Array.from({length: N+1}, (_, i) => ({ x: -0.45 + 0.9*i/N, y })));
    }
    run(A, "아치", Array.from({length: N+1}, (_, i) => { const a = Math.PI*i/N; return { x: 0.45*Math.cos(a), y: 0.05 + 0.45*Math.sin(a) }; }));
  }
});
