import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Group, Mesh, Quaternion, Vector3 } from "three";
import type { Materials } from "../../../core/materials";
import type { Rapier, Vec3Like } from "../../types";
import { DOMINO, DOMINO_POSITIONS, DOMINO_YAW } from "./plan";

/** A domino has fallen once it leans this far from the vertical (radians). */
export const FALLEN_TILT = (60 * Math.PI) / 180;
/** It has been struck once it leans this far. */
export const STRUCK_TILT = (12 * Math.PI) / 180;
/** Seconds one domino takes to stand up again, and the delay between neighbours. */
const RISE_TIME = 0.22;
const RISE_STAGGER = 0.012;

const UPRIGHT = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), DOMINO_YAW);

interface Piece {
  body: RAPIER.RigidBody | null;
  readonly mesh: Mesh;
  /** The pose the domino lies in when it starts to stand up. */
  from: { position: Vec3Like; rotation: Quaternion };
}

/**
 * Twenty wooden dominoes on a deck. They are ordinary dynamic bodies that the marble and each other topple. To stand them
 * up again the row takes them over as kinematic bodies, tips each back to the vertical (the last first, the first last)
 * and gives them back to the physics.
 */
export class DominoRow {
  readonly group = new Group();
  private readonly pieces: Piece[];
  private rapier: Rapier | null = null;
  private rising: number | null = null;

  constructor(materials: Materials) {
    this.group.name = "dominoes";
    this.pieces = DOMINO_POSITIONS.map((p) => {
      const mesh = new Mesh(new BoxGeometry(DOMINO.thickness, DOMINO.height, DOMINO.width), materials.get("wood"));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.set(p.x, p.y, p.z);
      mesh.quaternion.copy(UPRIGHT);
      this.group.add(mesh);
      return { body: null, mesh, from: { position: p, rotation: UPRIGHT.clone() } };
    });
  }

  get count(): number {
    return this.pieces.length;
  }

  /** True while the row is being stood up. */
  get isRising(): boolean {
    return this.rising !== null;
  }

  /** Lean of domino `k` from the vertical, in radians. */
  tilt(k: number): number {
    const body = this.pieces[k]?.body;
    if (body === null || body === undefined) return 0;
    const q = body.rotation();
    return Math.acos(Math.min(1, Math.max(-1, 1 - 2 * (q.x * q.x + q.z * q.z))));
  }

  /** How many dominoes lean further than `limit`. */
  leaning(limit: number): number {
    let n = 0;
    for (let k = 0; k < this.pieces.length; k++) if (this.tilt(k) > limit) n++;
    return n;
  }

  /** The speed of the fastest domino (m/s), to see when the row has settled. */
  fastest(): number {
    let top = 0;
    for (const { body } of this.pieces) {
      if (body === null || body.bodyType() !== this.rapier?.RigidBodyType.Dynamic) continue;
      const v = body.linvel();
      const w = body.angvel();
      top = Math.max(top, Math.hypot(v.x, v.y, v.z) + 0.05 * Math.hypot(w.x, w.y, w.z));
    }
    return top;
  }

  /** New bodies in a new world, every domino standing. */
  build(rapier: Rapier, world: RAPIER.World): void {
    this.rapier = rapier;
    this.rising = null;
    const q = { x: UPRIGHT.x, y: UPRIGHT.y, z: UPRIGHT.z, w: UPRIGHT.w };
    this.pieces.forEach((piece, k) => {
      const p = DOMINO_POSITIONS[k] as Vec3Like;
      const body = world.createRigidBody(
        rapier.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setLinearDamping(0.05).setAngularDamping(0.05),
      );
      world.createCollider(
        rapier.ColliderDesc.cuboid(DOMINO.thickness / 2, DOMINO.height / 2, DOMINO.width / 2)
          .setDensity(DOMINO.density)
          .setFriction(DOMINO.friction)
          .setRestitution(DOMINO.restitution),
        body,
      );
      piece.body = body;
    });
  }

  /** The JS state back to the start (the bodies come with the next `build`). */
  reset(): void {
    this.rising = null;
    this.pieces.forEach((piece, k) => {
      piece.from = { position: DOMINO_POSITIONS[k] as Vec3Like, rotation: UPRIGHT.clone() };
      piece.body = null;
    });
  }

  /** Takes the row over to stand it up. */
  startRising(): void {
    const rapier = this.rapier;
    if (rapier === null) return;
    for (const piece of this.pieces) {
      const body = piece.body;
      if (body === null) continue;
      const t = body.translation();
      const r = body.rotation();
      piece.from = { position: { x: t.x, y: t.y, z: t.z }, rotation: new Quaternion(r.x, r.y, r.z, r.w) };
      body.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true);
    }
    this.rising = 0;
  }

  /** Advances the stand-up. Returns true on the step the last domino is upright and handed back to the physics. */
  rise(dt: number): boolean {
    const rapier = this.rapier;
    if (this.rising === null || rapier === null) return false;
    this.rising += dt;
    const last = this.pieces.length - 1;
    let done = true;
    this.pieces.forEach((piece, k) => {
      const body = piece.body;
      if (body === null) return;
      // The last domino goes first, so none stands up into a neighbour that still leans on it.
      const t = (this.rising as number) - (last - k) * RISE_STAGGER;
      const u = Math.min(1, Math.max(0, t / RISE_TIME));
      if (u < 1) done = false;
      const s = u * u * (3 - 2 * u);
      const home = DOMINO_POSITIONS[k] as Vec3Like;
      const q = piece.from.rotation.clone().slerp(UPRIGHT, s);
      // Lift a little in the middle of the stroke, so a domino does not scrape the deck as it turns.
      const lift = 0.006 * Math.sin(Math.PI * s);
      body.setNextKinematicTranslation({
        x: piece.from.position.x + (home.x - piece.from.position.x) * s,
        y: piece.from.position.y + (home.y - piece.from.position.y) * s + lift,
        z: piece.from.position.z + (home.z - piece.from.position.z) * s,
      });
      body.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    });
    if (!done) return false;
    for (const [k, piece] of this.pieces.entries()) {
      const body = piece.body;
      if (body === null) continue;
      const home = DOMINO_POSITIONS[k] as Vec3Like;
      body.setBodyType(rapier.RigidBodyType.Dynamic, true);
      body.setTranslation(home, true);
      body.setRotation({ x: UPRIGHT.x, y: UPRIGHT.y, z: UPRIGHT.z, w: UPRIGHT.w }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    this.rising = null;
    return true;
  }

  /** Copies the bodies' poses to the meshes. */
  sync(): void {
    for (const { body, mesh } of this.pieces) {
      if (body === null) continue;
      const t = body.translation();
      const r = body.rotation();
      mesh.position.set(t.x, t.y, t.z);
      mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }
}
