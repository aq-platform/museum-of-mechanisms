import { Vector3 } from "three";
import { stageLayout } from "../../layout";

export const layout = stageLayout("M19");

// Four alternating bends, with horizontal, unbanked hand-off stubs at both ports.
const knots = [
  new Vector3(-4.125, 4, 0.06),
  new Vector3(-3.88, 3.81, 0.36),
  new Vector3(-3.62, 3.61, 0.65),
  new Vector3(-3.38, 3.4, 1.16),
  new Vector3(-3.06, 3.2, 1.125),
];
const headings = [Math.PI / 2, 0, Math.PI / 2, -Math.PI / 4, 0];

export const path: Vector3[] = [new Vector3(-4.125, 4, 0)];
export const banks: number[] = [0];
export const turnEnds: number[] = [];
for (let turn = 0; turn < 4; turn++) {
  const a = knots[turn]!;
  const b = knots[turn + 1]!;
  const length = a.distanceTo(b) * 0.45;
  const c = a.clone().add(new Vector3(Math.cos(headings[turn]!), -0.4, Math.sin(headings[turn]!)).multiplyScalar(length));
  const d = b.clone().sub(new Vector3(Math.cos(headings[turn + 1]!), -0.4, Math.sin(headings[turn + 1]!)).multiplyScalar(length));
  if (turn === 0) c.y = a.y;
  if (turn === 3) d.y = b.y;
  for (let i = turn === 0 ? 0 : 1; i <= 20; i++) {
    const t = i / 20;
    const u = 1 - t;
    path.push(a.clone().multiplyScalar(u ** 3).addScaledVector(c, 3 * u * u * t)
      .addScaledVector(d, 3 * u * t * t).addScaledVector(b, t ** 3));
    // Alternate the roll so the surface normal leans toward the inside of each bend.
    banks.push((turn % 2 === 0 ? -1 : 1) * 0.16 * Math.sin(Math.PI * t));
  }
  turnEnds.push(path.length - 1);
}
path.push(new Vector3(-3, 3.2, 1.125));
banks.push(0);

export const rollers = path.slice(1, -1).flatMap((point, i) => {
  const tangent = path[i + 2]!.clone().sub(path[i]!).normalize();
  const side = new Vector3().crossVectors(new Vector3(0, 1, 0), tangent).normalize();
  const axis = new Vector3().crossVectors(tangent, side).normalize();
  return [-1, 1].map((sign) => ({
    position: point.clone().addScaledVector(side, sign * 0.0335),
    axis: axis.clone().multiplyScalar(sign),
  }));
});
