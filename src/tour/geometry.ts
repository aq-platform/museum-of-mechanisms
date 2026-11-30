/** Tour camera geometry (T01–T41, T73), shared by the planner and headless checks. */
import { PerspectiveCamera, Vector3 } from "three";
import { SLAB_THICKNESS } from "../building/shell";
import { getWorld, insideBuilding, pushOut } from "../building/world";
import { CAMERA, HALL_HEIGHT, MEZZANINE, PLINTHS, ROTUNDA, footprint } from "../layout";
import type { Box, Plinth } from "../layout";

export interface Point { x: number; y: number; z: number }
export interface Shot { position: Point; target: Point; fov: number }
export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

/** A camera sphere, including the exploded size reservations and the balcony slab. */
export function clear(p: Point): boolean {
  const margin = CAMERA.clearance + 0.01;
  if (p.y < margin || !insideBuilding(p.x, p.z, margin)) return false;
  if (Math.hypot(p.x, p.z) > ROTUNDA.radius && p.y > HALL_HEIGHT - margin) return false;
  const r = Math.hypot(p.x, p.z);
  if (r >= MEZZANINE.railingRadius - margin && r <= MEZZANINE.outerRadius + margin && p.y > MEZZANINE.height - SLAB_THICKNESS - margin && p.y < MEZZANINE.height + margin) return false;
  for (const o of getWorld().near(p.x, p.z)) {
    if (p.y > o.yMin - margin && p.y < o.yMax + margin && pushOut(o, p.x, p.z, margin) !== null) return false;
  }
  return PLINTHS.every((plinth) => {
    if (p.y > plinth.plinth.height + plinth.sizeLimit.exploded.height + margin) return true;
    return pushOut({ ...footprint(plinth), kind: "box", yMin: 0, yMax: 10, label: plinth.id }, p.x, p.z, margin) === null;
  });
}

export function clearSegment(a: Point, b: Point): boolean {
  const n = Math.max(1, Math.ceil(distance(a, b) / 0.08));
  for (let i = 0; i <= n; i++) if (!clear(mix(a, b, i / n))) return false;
  return true;
}

export function corners(p: Plinth, box: Box): Vector3[] {
  const points: Vector3[] = [];
  for (const u of [-box.depth / 2, box.depth / 2]) for (const v of [-box.width / 2, box.width / 2]) for (const y of [0, box.height]) {
    points.push(new Vector3(p.x + u * Math.cos(p.yaw) - v * Math.sin(p.yaw), p.plinth.height + y, p.z + u * Math.sin(p.yaw) + v * Math.cos(p.yaw)));
  }
  return points;
}

export function projection(shot: Shot, p: Plinth, box: Box, aspect: number): { inside: boolean; height: number } {
  const camera = new PerspectiveCamera(shot.fov, aspect, 0.1, 500);
  camera.position.copy(shot.position);
  camera.lookAt(shot.target.x, shot.target.y, shot.target.z);
  camera.updateMatrixWorld();
  const projected = corners(p, box).map((c) => c.project(camera));
  return {
    inside: projected.every((c) => Math.abs(c.x) <= 0.8 && Math.abs(c.y) <= 0.8 && c.z > -1 && c.z < 1),
    height: (Math.max(...projected.map((c) => c.y)) - Math.min(...projected.map((c) => c.y))) / 2,
  };
}

export interface ExhibitShot {
  plinth: Plinth;
  angle: number;
  radius: number;
  y: number;
  fov: number;
}
export const ORBIT = Math.PI / 6;
export function exhibitShot(s: ExhibitShot, progress: number, reduced = false): Shot {
  const angle = s.angle + (reduced ? 0 : (progress - 0.5) * ORBIT);
  return {
    position: { x: s.plinth.x + s.radius * Math.cos(angle), y: s.y, z: s.plinth.z + s.radius * Math.sin(angle) },
    target: { x: s.plinth.x, y: s.plinth.plinth.height + s.plinth.sizeLimit.exploded.height / 2, z: s.plinth.z },
    fov: s.fov,
  };
}

/** Search a complete 30° arc, checking both aspect ratios and both assembled/exploded limits. */
export function frameExhibit(p: Plinth): ExhibitShot {
  for (const offset of [0, 0.5, 1, 1.5, 2]) {
    for (let turn = 0; turn < 360; turn += 5) {
      const angle = p.view.yaw + turn * Math.PI / 180;
      for (let radius = 3; radius <= 9; radius += 0.25) {
        const s = { plinth: p, angle, radius, y: p.plinth.height + p.sizeLimit.exploded.height / 2 + offset, fov: 60 };
        let valid = true;
        for (let i = 0; i <= 12 && valid; i++) {
          const shot = exhibitShot(s, i / 12);
          valid = clear(shot.position);
          if (valid) for (const box of [p.sizeLimit.assembled, p.sizeLimit.exploded]) {
            const projected = projection(shot, p, box, 4 / 3);
            if (!projected.inside || projected.height < 0.4) { valid = false; break; }
          }
        }
        if (valid) return s;
      }
    }
  }
  throw new Error(`No tour framing for ${p.id}`);
}
