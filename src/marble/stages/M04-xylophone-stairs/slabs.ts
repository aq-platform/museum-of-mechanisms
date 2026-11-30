import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import type { Material } from "three";
import { MARBLE, SURFACE } from "../../constants";
import type { Rapier, Vec3Like } from "../../types";
import { TRACK } from "./track";

/** A box in world space: a collider and a mesh instance. `size` is the full width, height and depth. */
export interface Slab {
  readonly centre: Vector3;
  readonly quaternion: Quaternion;
  readonly size: Vector3;
}

export const UP = new Vector3(0, 1, 0);

/** The frame of a segment from `a` to `b`: x along it, y as close to up as possible. */
function frame(a: Vec3Like, b: Vec3Like): { length: number; quaternion: Quaternion; y: Vector3; z: Vector3; mid: Vector3 } {
  const d = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
  const length = d.length();
  const x = d.clone().divideScalar(length);
  const z = new Vector3().crossVectors(x, UP).normalize();
  const y = new Vector3().crossVectors(z, x).normalize();
  const quaternion = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  return { length, quaternion, y, z, mid: new Vector3((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2) };
}

/** The floor and the two walls along a path of marble centres. */
export function gutter(path: readonly Vec3Like[]): { floors: Slab[]; walls: Slab[] } {
  const floors: Slab[] = [];
  const walls: Slab[] = [];
  const width = 2 * (TRACK.channel + TRACK.wallThickness);
  for (let i = 0; i + 1 < path.length; i++) {
    const f = frame(path[i] as Vec3Like, path[i + 1] as Vec3Like);
    const length = f.length + 0.004;
    const top = f.mid.clone().addScaledVector(f.y, -MARBLE.radius);
    floors.push({
      centre: top.clone().addScaledVector(f.y, -TRACK.floorThickness / 2),
      quaternion: f.quaternion,
      size: new Vector3(length, TRACK.floorThickness, width),
    });
    for (const side of [-1, 1]) {
      walls.push({
        centre: top
          .clone()
          .addScaledVector(f.y, TRACK.wallHeight / 2)
          .addScaledVector(f.z, side * (TRACK.channel + TRACK.wallThickness / 2)),
        quaternion: f.quaternion,
        size: new Vector3(length, TRACK.wallHeight, TRACK.wallThickness),
      });
    }
  }
  return { floors, walls };
}

/** A floor the marble meets on a flight: where it arrives on it (z) and the height of its centre there. */
export interface Step {
  readonly from: number;
  readonly level: number;
}

/**
 * The low walls on both sides of a flight of bars that keep a bouncing marble on its way down. Each wall runs from the
 * arrival edge of its step to that of the next (the last one to `end`), from the level below it to a little above its own.
 */
export function cheeks(x: number, steps: readonly Step[], end: number, endLevel: number): Slab[] {
  const out: Slab[] = [];
  const identity = new Quaternion();
  steps.forEach((step, j) => {
    const next = steps[j + 1];
    const to = next?.from ?? end;
    const upper = step.level + 0.03;
    const lower = (next?.level ?? endLevel) - MARBLE.radius - 0.012;
    for (const side of [-1, 1]) {
      out.push({
        centre: new Vector3(x + side * (TRACK.channel + TRACK.wallThickness / 2), (upper + lower) / 2, (step.from + to) / 2),
        quaternion: identity,
        size: new Vector3(TRACK.wallThickness, upper - lower, Math.abs(step.from - to)),
      });
    }
  });
  return out;
}

export function instanced(slabs: readonly Slab[], material: Material): InstancedMesh {
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, slabs.length);
  const matrix = new Matrix4();
  slabs.forEach((s, i) => {
    mesh.setMatrixAt(i, matrix.compose(s.centre, s.quaternion, s.size));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/**
 * A fixed collider for a slab. Walls are polished: with friction 0 and the minimum combine rule they guide a marble
 * without gripping it, so a turn does not set it spinning about the vertical.
 */
export const collider = (rapier: Rapier, s: Slab, polished = false): RAPIER.ColliderDesc => {
  const desc = rapier.ColliderDesc.cuboid(s.size.x / 2, s.size.y / 2, s.size.z / 2)
    .setTranslation(s.centre.x, s.centre.y, s.centre.z)
    .setRotation({ x: s.quaternion.x, y: s.quaternion.y, z: s.quaternion.z, w: s.quaternion.w })
    .setFriction(polished ? 0 : SURFACE.friction)
    .setRestitution(SURFACE.restitution);
  return polished ? desc.setFrictionCombineRule(rapier.CoefficientCombineRule.Min) : desc;
};
