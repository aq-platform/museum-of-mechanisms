import { stageLayout } from "../../layout";
import type { Vec3Like } from "../../types";

export const layout = stageLayout("M17");
export const AXLE = { x: -3.75, y: 4.77, z: 0.3753553390593274 };
export const RADIUS = 0.25;
export const QUARTER = Math.PI / 2;

export function cupPosition(angle: number): Vec3Like {
  const a = Math.PI / 4 - angle;
  return { x: AXLE.x, y: AXLE.y + RADIUS * Math.sin(a), z: AXLE.z + RADIUS * Math.cos(a) };
}

function curve(a: Vec3Like, b: Vec3Like, u: Vec3Like, v: Vec3Like): Vec3Like[] {
  return Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    const p = (key: "x" | "y" | "z"): number =>
      (2 * t ** 3 - 3 * t * t + 1) * a[key] + (t ** 3 - 2 * t * t + t) * u[key] +
      (-2 * t ** 3 + 3 * t * t) * b[key] + (t ** 3 - t * t) * v[key];
    return { x: p("x"), y: p("y"), z: p("z") };
  });
}

const loading = cupPosition(0);
const unloading = cupPosition(QUARTER);
export const INLET = curve(layout.entry.position, { x: loading.x, y: loading.y + 0.035, z: loading.z - 0.035 },
  { x: 0, y: 0, z: 0.5 }, { x: 0, y: 0, z: 0.4 });
export const OUTLET = curve({ x: unloading.x + 0.035, y: unloading.y - 0.038, z: unloading.z }, layout.exit.position,
  { x: 0.5, y: 0, z: 0 }, { x: 0, y: 0, z: -0.6 });

/** Raised lateral rods, with the same geometry for physics and rendering. */
export const TRACKS = [INLET, OUTLET].flatMap((path) => [path, ...[-1, 1].map((side) =>
  path.map((p, i) => {
    const a = path[Math.max(0, i - 1)]!;
    const b = path[Math.min(path.length - 1, i + 1)]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    return {
      x: p.x - side * (b.z - a.z) / len * 0.027,
      y: p.y + 0.018,
      z: p.z + side * (b.x - a.x) / len * 0.027,
    };
  }),
)]);
