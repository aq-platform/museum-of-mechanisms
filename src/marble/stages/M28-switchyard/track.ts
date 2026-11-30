import { Vector3 } from "three";
import { stageLayout } from "../../layout";

export const layout = stageLayout("M28");
export const SPEED = 0.72;
const SAMPLES = 48;

/** Three smooth branches with common, horizontal receiving and discharge rails. */
export function track(branch: number): Vector3[] {
  const points = [new Vector3(2.925, 3.8, 0), new Vector3(2.925, 3.8, 0.06)];
  for (let i = 1; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const s = t * t * (3 - 2 * t);
    points.push(new Vector3(2.925 - 0.95 * s + (branch - 1) * 0.25 * Math.sin(Math.PI * t) ** 2,
      3.8 - 0.8 * s, 0.06 + 1.28 * t));
  }
  points.push(new Vector3(1.975, 3, 1.5));
  return points;
}

export const tracks = [0, 1, 2].map(track);
export const lengths = tracks.map((path) => path.slice(1).reduce((sum, p, i) => sum + p.distanceTo(path[i]!), 0));

export function pose(branch: number, distance: number): { point: Vector3; direction: Vector3 } {
  const path = tracks[branch]!;
  let left = distance;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const length = a.distanceTo(b);
    if (left <= length || i === path.length - 1) {
      return { point: a.clone().lerp(b, Math.min(1, left / length)), direction: b.clone().sub(a).normalize() };
    }
    left -= length;
  }
  throw new Error("M28 rail has no segments");
}
