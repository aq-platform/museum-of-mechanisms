import { Vector3 } from "three";
import { stageLayout } from "../../layout";

export const layout = stageLayout("M16");
const a = new Vector3(-3.12, 5.8, -0.375);
const b = new Vector3(-4.125, 5.1, -0.12);
const tangent = 1.05;
export const path = [new Vector3(-3, 5.8, -0.375), a];
for (let i = 1; i <= 16; i++) {
  const t = i / 16;
  path.push(a.clone().multiplyScalar(2 * t ** 3 - 3 * t ** 2 + 1)
    .addScaledVector(new Vector3(-tangent, 0, 0), t ** 3 - 2 * t ** 2 + t)
    .addScaledVector(b, -2 * t ** 3 + 3 * t ** 2)
    .addScaledVector(new Vector3(0, 0, tangent), t ** 3 - t ** 2));
}
path.push(new Vector3(-4.125, 5.1, 0));
const lengths = path.slice(1).map((p, i) => p.distanceTo(path[i]!));
export const length = lengths.reduce((sum, n) => sum + n, 0);
export function along(distance: number): { point: Vector3; direction: Vector3 } {
  let left = distance;
  for (let i = 0; i < lengths.length; i++) {
    const n = lengths[i]!;
    if (left <= n || i === lengths.length - 1) {
      const direction = path[i + 1]!.clone().sub(path[i]!).divideScalar(n);
      return { point: path[i]!.clone().addScaledVector(direction, left), direction };
    }
    left -= n;
  }
  throw new Error("M16 rail is empty");
}
