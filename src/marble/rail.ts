import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { CylinderGeometry, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import type { Material } from "three";
import type { Vec3Like } from "../audio/types";
import { MARBLE, SURFACE } from "./constants";
import type { Rapier } from "./types";

/**
 * The standard rail: two round rods side by side that a marble rides between. Every stage's track uses it, so a marble
 * that leaves one stage fits the next. `gauge` is the distance between the rod axes.
 */
export const RAIL = {
  gauge: 0.018,
  rodRadius: 0.004,
} as const;

/** Height of the marble's centre above the plane of the two rod axes when it rests on the rail. */
export const RAIL_SEAT = Math.sqrt((MARBLE.radius + RAIL.rodRadius) ** 2 - (RAIL.gauge / 2) ** 2);

const UP = new Vector3(0, 1, 0);

export interface RailOptions {
  /** Banking in radians, one value for the whole path or one per point; the angle the rail is rolled about its direction of travel. Default 0. */
  readonly bank?: number | readonly number[];
}

interface Segment {
  readonly a: Vector3;
  readonly b: Vector3;
  /** Rod axis offsets from the segment centre line: left rod and right rod. */
  readonly rods: readonly [Vector3, Vector3];
  readonly length: number;
  readonly quaternion: Quaternion;
}

function bankAt(bank: RailOptions["bank"], i: number): number {
  if (bank === undefined) return 0;
  return typeof bank === "number" ? bank : (bank[i] ?? 0);
}

/** Splits a centre line of marble-centre points into segments with the rod positions for each. */
function segments(path: readonly Vec3Like[], options: RailOptions): Segment[] {
  if (path.length < 2) throw new Error("A rail needs at least two points");
  const out: Segment[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const p = path[i] as Vec3Like;
    const q = path[i + 1] as Vec3Like;
    const a = new Vector3(p.x, p.y, p.z);
    const b = new Vector3(q.x, q.y, q.z);
    const d = b.clone().sub(a);
    const length = d.length();
    if (length < 1e-6) continue;
    d.divideScalar(length);
    // The sideways direction stays horizontal; the surface normal is perpendicular to both.
    let side = new Vector3().crossVectors(UP, d);
    if (side.lengthSq() < 1e-9) side = new Vector3(1, 0, 0);
    side.normalize();
    const bank = (bankAt(options.bank, i) + bankAt(options.bank, i + 1)) / 2;
    side.applyAxisAngle(d, bank);
    const normal = new Vector3().crossVectors(d, side).normalize();
    const down = normal.clone().multiplyScalar(-RAIL_SEAT);
    const half = RAIL.gauge / 2;
    out.push({
      a,
      b,
      rods: [side.clone().multiplyScalar(half).add(down), side.clone().multiplyScalar(-half).add(down)],
      length,
      quaternion: new Quaternion().setFromUnitVectors(UP, d),
    });
  }
  return out;
}

/**
 * Adds the standard rail along `path`, the centre line of the marble's centre, to `world` as fixed colliders on `body`
 * (a new fixed body at the origin when omitted). Every rod has the marble surface's friction and restitution.
 */
export function addRail(
  rapier: Rapier,
  world: RAPIER.World,
  path: readonly Vec3Like[],
  options: RailOptions = {},
  body: RAPIER.RigidBody = world.createRigidBody(rapier.RigidBodyDesc.fixed()),
): RAPIER.RigidBody {
  for (const s of segments(path, options)) {
    const mid = s.a.clone().add(s.b).multiplyScalar(0.5);
    for (const rod of s.rods) {
      const c = mid.clone().add(rod);
      const desc = rapier.ColliderDesc.capsule(s.length / 2, RAIL.rodRadius)
        .setTranslation(c.x, c.y, c.z)
        .setRotation({ x: s.quaternion.x, y: s.quaternion.y, z: s.quaternion.z, w: s.quaternion.w })
        .setFriction(SURFACE.friction)
        .setRestitution(SURFACE.restitution);
      world.createCollider(desc, body);
    }
  }
  return body;
}

/** The rods of the rail along `path` as one instanced mesh. Use a metal material from `rt.materials`. */
export function railMesh(path: readonly Vec3Like[], material: Material, options: RailOptions = {}): InstancedMesh {
  const segs = segments(path, options);
  const geometry = new CylinderGeometry(RAIL.rodRadius, RAIL.rodRadius, 1, 8, 1);
  const mesh = new InstancedMesh(geometry, material, segs.length * 2);
  const matrix = new Matrix4();
  const scale = new Vector3();
  const position = new Vector3();
  let n = 0;
  for (const s of segs) {
    const mid = s.a.clone().add(s.b).multiplyScalar(0.5);
    scale.set(1, s.length, 1);
    for (const rod of s.rods) {
      position.copy(mid).add(rod);
      matrix.compose(position, s.quaternion, scale);
      mesh.setMatrixAt(n++, matrix);
    }
  }
  mesh.castShadow = true;
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}
