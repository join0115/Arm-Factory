import { it } from "vitest";
import { DEFAULT_ARM as A, PHI_DOWN, deg, toDeg, jointDistance, forwardKinematics, normalizeAngle,
  inverseKinematicsPreferOrientation, inverseKinematicsFixedOrientation, type Joints } from "../src/lib/robotics/kinematics";
import { stepToward, MAX_JOINT_SPEED } from "../src/lib/robotics/motion";

const DT = 1 / 60;
function run(name: string, path: {x:number;y:number}[]) {
  let q: Joints = [deg(70), deg(-100), deg(-60)];
  const s = inverseKinematicsFixedOrientation(A, path[0], PHI_DOWN, q); if (s.ok) q = s.q;
  let goal = q; let maxStep = 0, maxTilt = 0, flips = 0, fails = 0, maxLag = 0;
  const frames = [...path, ...Array(90).fill(path[path.length - 1])]; // 끝나고 1.5초 정착
  const marks: string[] = [];
  frames.forEach((t, i) => {
    const r = inverseKinematicsPreferOrientation(A, t, PHI_DOWN, goal);
    if (r.ok) { if (Math.sign(r.q[1]) !== Math.sign(goal[1])) flips++; goal = r.q; } else fails++;
    const next = stepToward(q, goal, MAX_JOINT_SPEED * DT);
    maxStep = Math.max(maxStep, jointDistance(next, q)); q = next;
    const p = forwardKinematics(A, q);
    const tilt = Math.abs(normalizeAngle(p.phi - PHI_DOWN));
    if (i < path.length) { maxTilt = Math.max(maxTilt, tilt); maxLag = Math.max(maxLag, Math.hypot(p.x - t.x, p.y - t.y)); }
    if (i < path.length && i % 30 === 0) marks.push(`${t.x.toFixed(2)}:${toDeg(tilt).toFixed(0)}°`);
  });
  const p = forwardKinematics(A, q); const t = path[path.length-1];
  console.log(`${name.padEnd(14)}| 실패 ${fails} | 프레임당 최대 관절이동 ${toDeg(maxStep).toFixed(1)}° | 팔꿈치 전환 ${flips} | 이동중 최대기울기 ${toDeg(maxTilt).toFixed(0)}° | 최대 지연 ${(maxLag*1000).toFixed(0)}mm | 정착 후 오차 ${(Math.hypot(p.x-t.x,p.y-t.y)*1000).toFixed(1)}mm, 기울기 ${toDeg(Math.abs(normalizeAngle(p.phi-PHI_DOWN))).toFixed(1)}°`);
  console.log("    x:기울기 ", marks.join("  "));
}
it("sim", () => {
  const N = 180; // 0.9m 를 3초에 (0.3 m/s)
  for (const y of [0.05, 0.15, 0.3]) {
    run(`좌←우 y=${y}`, Array.from({length: N+1}, (_, i) => ({ x: 0.45 - 0.9*i/N, y })));
    run(`좌→우 y=${y}`, Array.from({length: N+1}, (_, i) => ({ x: -0.45 + 0.9*i/N, y })));
  }
  run("아치", Array.from({length: N+1}, (_, i) => { const a = Math.PI*i/N; return { x: 0.45*Math.cos(a), y: 0.05 + 0.45*Math.sin(a) }; }));
  run("고리 밖(먼곳)", Array.from({length: N+1}, (_, i) => ({ x: 0.3 + 0.3*i/N, y: 0.05 })));
});
