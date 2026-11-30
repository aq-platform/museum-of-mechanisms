import { Matrix4, Quaternion, Vector3 } from "three";
import { stageLayout } from "../../layout";
import type { Vec3Like } from "../../types";

interface TrackPoint {
  p: Vector3;
  normal: Vector3;
}
const points: TrackPoint[] = [];
const vector = (p: Vec3Like): Vector3 => new Vector3(p.x, p.y, p.z);

function curve(a: Vec3Like, b: Vec3Like, ta: Vec3Like, tb: Vec3Like, count: number): void {
  for (let i = 1; i <= count; i++) {
    const t = i / count;
    const p = vector(a).multiplyScalar(2 * t ** 3 - 3 * t * t + 1)
      .addScaledVector(vector(ta), t ** 3 - 2 * t * t + t)
      .addScaledVector(vector(b), -2 * t ** 3 + 3 * t * t)
      .addScaledVector(vector(tb), t ** 3 - t * t);
    points.push({ p, normal: new Vector3(0, 1, 0) });
  }
}

const layout = stageLayout("M05");
export const LOOP_RADIUS = 0.09;
export const LOOP_START = new Vector3(2.25, 8.4, 0.65);
points.push({ p: vector(layout.entry.position), normal: new Vector3(0, 1, 0) });
const lead = vector(layout.entry.position).add(new Vector3(0, 0, 0.06));
points.push({ p: lead, normal: new Vector3(0, 1, 0) });
curve(lead, LOOP_START, { x: 0, y: 0, z: 0.8 }, { x: 0.6, y: 0, z: 0 }, 12);
export const LOOP_FIRST = points.length - 1;
// A small axial pitch separates the incoming and outgoing rails at the foot of the loop.
for (let i = 1; i <= 32; i++) {
  const angle = i * Math.PI * 2 / 32;
  points.push({
    p: new Vector3(2.25 + LOOP_RADIUS * Math.sin(angle), 8.4 + LOOP_RADIUS * (1 - Math.cos(angle)), 0.65 + 0.07 * i / 32),
    normal: new Vector3(-Math.sin(angle), Math.cos(angle), 0),
  });
}
export const LOOP_LAST = points.length - 1;
const outlet = vector(layout.exit.position).add(new Vector3(0, 0, 0.25));
curve(points[points.length - 1]!.p, outlet, { x: 0.8, y: 0, z: 0 }, { x: 0, y: 0, z: -0.8 }, 12);
points.push({ p: vector(layout.exit.position).add(new Vector3(0, 0, 0.08)), normal: new Vector3(0, 1, 0) });
points.push({ p: vector(layout.exit.position), normal: new Vector3(0, 1, 0) });

export const TRACK = points.map(v => v.p);
export const SEGMENTS = points.slice(0, -1).map((v, i) => {
  const b = points[i + 1]!;
  const direction = b.p.clone().sub(v.p).normalize();
  const normal = v.normal.clone().add(b.normal).normalize();
  const side = direction.clone().cross(normal).normalize();
  const up = side.clone().cross(direction).normalize();
  return {
    a: v.p, b: b.p, length: v.p.distanceTo(b.p), direction,
    rotation: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(direction, up, side)),
  };
});
export const TRACK_LENGTH = SEGMENTS.reduce((sum, s) => sum + s.length, 0);

/** Centre and frame at a carrier distance; the straight port segments extend for the handoff. */
export function along(distance: number): { position: Vector3; rotation: Quaternion } {
  let remaining = distance;
  for (const [i, s] of SEGMENTS.entries()) {
    if (remaining <= s.length || i === SEGMENTS.length - 1) {
      return { position: s.a.clone().addScaledVector(s.direction, remaining), rotation: s.rotation };
    }
    remaining -= s.length;
  }
  throw new Error("M05 track has no segments");
}

/** A sensor measurement, used to keep the physical lug behind its marble. */
export function project(p: Vec3Like): { distance: number; offset: number; direction: Vector3; segment: number } {
  let best = Infinity;
  let result = { distance: 0, offset: 0, direction: SEGMENTS[0]!.direction, segment: 0 };
  let offset = 0;
  for (let i = 0; i < SEGMENTS.length; i++) {
    const s = SEGMENTS[i]!;
    const x = p.x - s.a.x;
    const y = p.y - s.a.y;
    const z = p.z - s.a.z;
    const run = x * s.direction.x + y * s.direction.y + z * s.direction.z;
    const clamped = Math.max(i === 0 ? -0.1 : 0, Math.min(i === SEGMENTS.length - 1 ? s.length + 0.1 : s.length, run));
    const distanceSquared = (x - s.direction.x * clamped) ** 2
      + (y - s.direction.y * clamped) ** 2 + (z - s.direction.z * clamped) ** 2;
    if (distanceSquared < best) {
      best = distanceSquared;
      result = { distance: offset + clamped, offset: Math.sqrt(distanceSquared), direction: s.direction, segment: i };
    }
    offset += s.length;
  }
  return result;
}
