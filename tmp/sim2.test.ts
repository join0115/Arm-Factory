import { it } from "vitest";
import { DEFAULT_ARM as A, PHI_DOWN, deg, toDeg, jointDistance, forwardKinematics, normalizeAngle, jointPositions,
  inverseKinematicsFixedOrientation, type Joints } from "../src/lib/robotics/kinematics";
import { MotionController } from "../src/lib/robotics/motion";
const DT = 1 / 60;
function run(name: string, path: {x:number;y:number}[], opt: object) {
  let q0: Joints = [deg(70), deg(-100), deg(-60)];
  const s = inverseKinematicsFixedOrientation(A, path[0], PHI_DOWN, q0); if (s.ok) q0 = s.q;
  const mc = new MotionController(A, q0);
  let prev = mc.q, maxStep = 0, maxTilt = 0, flips = 0, maxLag = 0, minY = 9, flipX = "";
  const frames = [...path, ...Array(90).fill(path[path.length-1])];
  frames.forEach((t, i) => {
    const before = Math.sign(mc.goal[1]);
    mc.setTarget(t, PHI_DOWN, opt);
    if (Math.sign(mc.goal[1]) !== before) { flips++; flipX += t.x.toFixed(2) + " "; }
    const q = mc.tick(DT);
    maxStep = Math.max(maxStep, jointDistance(q, prev)); prev = q;
    const p = forwardKinematics(A, q); const tilt = Math.abs(normalizeAngle(p.phi - PHI_DOWN));
    minY = Math.min(minY, ...jointPositions(A, q).slice(1).map(v => v.y));
    if (i < path.length) { maxTilt = Math.max(maxTilt, tilt); maxLag = Math.max(maxLag, Math.hypot(p.x-t.x,p.y-t.y)); }
  });
  const p = forwardKinematics(A, mc.q), t = path[path.length-1];
  console.log(`${name.padEnd(10)}| 프레임 최대이동 ${toDeg(maxStep).toFixed(1)}° | 전환 ${flips}회 @x=${flipX}| 최대기울기 ${toDeg(maxTilt).toFixed(0)}° | 최대지연 ${(maxLag*1000).toFixed(0)}mm | 최저 관절높이 ${(minY*1000).toFixed(0)}mm | 정착: 오차 ${(Math.hypot(p.x-t.x,p.y-t.y)*1000).toFixed(1)}mm 기울기 ${toDeg(Math.abs(normalizeAngle(p.phi-PHI_DOWN))).toFixed(1)}°`);
}
it("sim2", () => {
  const N = 180;
  for (const [w, pw] of [[3, 1], [3, 0.2], [6, 0.2]]) {
    console.log(`--- tiltWeight=${w} proximityWeight=${pw} flipPenalty=1`);
    const opt = { tiltWeight: w, proximityWeight: pw, flipPenalty: 1 };
    for (const y of [0.05, 0.15, 0.3]) {
      run(`←y=${y}`, Array.from({length: N+1}, (_, i) => ({ x: 0.45 - 0.9*i/N, y })), opt);
      run(`→y=${y}`, Array.from({length: N+1}, (_, i) => ({ x: -0.45 + 0.9*i/N, y })), opt);
    }
  }
});
