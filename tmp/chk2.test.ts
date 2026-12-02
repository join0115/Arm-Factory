import { it } from "vitest";
import { DEFAULT_ARM as A, PHI_DOWN, deg, toDeg, forwardKinematics, jointDistance, inverseKinematics, nearestEquivalent, type Joints } from "../src/lib/robotics/kinematics";
import { MotionController } from "../src/lib/robotics/motion";
it("chk2", () => {
  const N = 180, DT = 1/60, OPT = { tiltWeight: 6, flipPenalty: 1 };
  const path = Array.from({length: N+1}, (_, i) => { const a = Math.PI*i/N; return { x: 0.45*Math.cos(a), y: 0.05 + 0.45*Math.sin(a) }; });
  const mc = new MotionController(A, [deg(70), deg(-100), deg(-60)] as Joints);
  for (let k = 0; k < 600; k++) { mc.setTarget(path[0], PHI_DOWN, OPT); mc.tick(DT); }
  for (const t of [...path, ...Array(90).fill(path[N])]) { mc.setTarget(t, PHI_DOWN, OPT); mc.tick(DT); }
  const f = (q: Joints) => q.map(v => toDeg(v).toFixed(1)).join("/");
  console.log("최종 goal", f(mc.goal), "q", f(mc.q), "phi", toDeg(forwardKinematics(A, mc.q).phi).toFixed(1));
  const down = inverseKinematics(A, { ...path[N], phi: PHI_DOWN }, "down");
  if (down.ok) { const n = nearestEquivalent(A, down.q, mc.goal); console.log("수직해(근접표현)", f(n), "관절거리", toDeg(jointDistance(n, mc.goal)).toFixed(0), "°"); }
});
