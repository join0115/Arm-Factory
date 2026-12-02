import { it } from "vitest";
import { DEFAULT_ARM as A, deg, toDeg, inverseKinematics, jointPositions, forwardKinematics, type Joints } from "../src/lib/robotics/kinematics";
it("chk3", () => {
  for (const e of ["up", "down"] as const) {
    const r = inverseKinematics(A, { x: 0.3, y: 0.2, phi: 0 }, e);
    const nf = inverseKinematics({ ...A, floorY: undefined }, { x: 0.3, y: 0.2, phi: 0 }, e);
    console.log(`(0.3,0.2,phi0) ${e}: ${r.ok ? "OK" : r.reason}`, nf.ok ? `q=${nf.q.map(v=>toDeg(v).toFixed(0))} 높이=${jointPositions(A, nf.q).slice(1).map(p=>(p.y*1000).toFixed(0))}` : "");
  }
  const q: Joints = [deg(185), deg(-20), deg(10)];
  console.log("어깨185 관절높이", jointPositions(A, q).slice(1).map(p => (p.y*1000).toFixed(0)));
});
