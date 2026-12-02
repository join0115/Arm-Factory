import { it } from "vitest";
import { DEFAULT_ARM as A, PHI_DOWN, deg, toDeg, inverseKinematics, jointPositions } from "../src/lib/robotics/kinematics";
it("chk", () => {
  const wide = { ...A, floorY: undefined, limits: [[-9,9],[-9,9],[-9,9]] as typeof A.limits };
  for (const tiltDeg of [0, 6, 12]) for (const e of ["up", "down"] as const) {
    const t = { x: -0.45, y: 0.05, phi: PHI_DOWN + deg(tiltDeg) };
    const free = inverseKinematics(wide, t, e);
    const real = inverseKinematics(A, t, e);
    const info = free.ok ? `q=${free.q.map(v => toDeg(v).toFixed(0)).join("/")} 관절높이=${jointPositions(A, free.q).slice(1).map(p => (p.y*1000).toFixed(0)).join("/")}mm` : free.reason;
    console.log(`기울기 ${tiltDeg}° ${e}: ${info} → 실제 팔: ${real.ok ? "OK" : real.reason}`);
  }
});
