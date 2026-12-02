import { it } from "vitest";
import { DEFAULT_ARM as A, PHI_DOWN, deg, toDeg, jointDistance, forwardKinematics, normalizeAngle,
  inverseKinematicsPreferOrientation, inverseKinematicsFixedOrientation, type Joints } from "../src/lib/robotics/kinematics";
import { stepToward, MAX_JOINT_SPEED } from "../src/lib/robotics/motion";
const DT = 1 / 60;
function run(path: {x:number;y:number}[], opt: object) {
  let q: Joints = [deg(70), deg(-100), deg(-60)];
  const s = inverseKinematicsFixedOrientation(A, path[0], PHI_DOWN, q); if (s.ok) q = s.q;
  let goal = q, maxTilt = 0, flips = 0, maxLag = 0, tiltSum = 0;
  for (const t of path) {
    const r = inverseKinematicsPreferOrientation(A, t, PHI_DOWN, goal, opt);
    if (r.ok) { if (Math.sign(r.q[1]) !== Math.sign(goal[1])) flips++; goal = r.q; }
    q = stepToward(q, goal, MAX_JOINT_SPEED * DT);
    const p = forwardKinematics(A, q); const tilt = Math.abs(normalizeAngle(p.phi - PHI_DOWN));
    maxTilt = Math.max(maxTilt, tilt); tiltSum += tilt; maxLag = Math.max(maxLag, Math.hypot(p.x-t.x, p.y-t.y));
  }
  return { flips, maxTilt: toDeg(maxTilt), avgTilt: toDeg(tiltSum/path.length), lag: maxLag*1000 };
}
it("tune", () => {
  const N = 180;
  const paths: Record<string, {x:number;y:number}[]> = {};
  for (const y of [0.05, 0.15, 0.3]) {
    paths[`←${y}`] = Array.from({length: N+1}, (_, i) => ({ x: 0.45 - 0.9*i/N, y }));
    paths[`→${y}`] = Array.from({length: N+1}, (_, i) => ({ x: -0.45 + 0.9*i/N, y }));
  }
  paths["왕복0.15"] = [...paths["←0.15"], ...paths["→0.15"]];
  for (const tiltWeight of [3, 6, 10]) for (const flipPenalty of [1, 2, 4]) {
    const res = Object.values(paths).map(p => run(p, { tiltWeight, flipPenalty }));
    const worst = (k: "maxTilt"|"lag") => Math.max(...res.map(r => r[k])).toFixed(0);
    const avg = (res.reduce((a, r) => a + r.avgTilt, 0) / res.length).toFixed(1);
    console.log(`w=${tiltWeight} flip=${flipPenalty} | 전환횟수 ${res.map(r=>r.flips).join(",")} | 최대기울기 ${worst("maxTilt")}° | 평균기울기 ${avg}° | 최대지연 ${worst("lag")}mm`);
  }
});
