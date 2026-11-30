import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Group, Mesh } from "three";
import type { Rapier, Vec3Like } from "../../types";
import type { Materials } from "../../../core/materials";
import { GATE } from "./plan";
import type { GatePlan } from "./plan";
import { MARBLE, SURFACE } from "../../constants";

/** Seconds a gate takes to rise or sink. */
const TRAVEL_TIME = 0.12;

/**
 * A brass post that rises between the two rods and stops a marble, or sinks below them and lets it by. A kinematic body
 * moved a little each step; a marble is never moved by anything but the post's face and gravity.
 */
export class Gate {
  private body: RAPIER.RigidBody | null = null;
  private position = 0;
  private wanted = 0;
  readonly mesh: Group;
  private readonly post: Mesh;
  private readonly cos: number;
  private readonly sin: number;

  constructor(
    readonly plan: GatePlan,
    materials: Materials,
  ) {
    this.cos = Math.cos(plan.heading);
    this.sin = Math.sin(plan.heading);
    this.mesh = new Group();
    this.mesh.name = `${plan.name} gate`;
    this.post = new Mesh(new BoxGeometry(2 * GATE.halfThick, GATE.height, 2 * GATE.halfWidth), materials.get("brass"));
    this.post.castShadow = true;
    this.post.rotation.y = -plan.heading;
    this.mesh.add(this.post);
    this.place();
  }

  /** 0 when closed (the post stands across the rail), 1 when open. */
  get openness(): number {
    return this.position;
  }

  get isClosed(): boolean {
    return this.position === 0;
  }

  get isOpen(): boolean {
    return this.position === 1;
  }

  /** Distance of `p` along the track's direction of travel from the post: negative before it, where a marble waits. */
  distanceAlong(p: Vec3Like): number {
    return (p.x - this.plan.at.x) * this.cos + (p.z - this.plan.at.z) * this.sin;
  }

  /** Sideways distance of `p` from the track's centre line at the post. */
  distanceAside(p: Vec3Like): number {
    return -(p.x - this.plan.at.x) * this.sin + (p.z - this.plan.at.z) * this.cos;
  }

  /** True when a marble centre is over the post, where closing would lift it off the rails. */
  blocked(marbles: readonly Vec3Like[]): boolean {
    const clear = MARBLE.radius + GATE.halfThick + 0.005;
    return marbles.some((p) => Math.abs(this.distanceAlong(p)) < clear && Math.abs(this.distanceAside(p)) < 0.02 && Math.abs(p.y - this.plan.at.y) < 0.03);
  }

  open(): void {
    this.wanted = 1;
  }

  close(): void {
    this.wanted = 0;
  }

  /** A new body in a new world, at the position the gate has now. */
  build(rapier: Rapier, world: RAPIER.World): void {
    const centre = this.centre();
    this.body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(centre.x, centre.y, centre.z));
    this.body.setRotation(this.rotation(), true);
    world.createCollider(
      rapier.ColliderDesc.cuboid(GATE.halfThick, GATE.height / 2, GATE.halfWidth).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution),
      this.body,
    );
  }

  get wantsOpen(): boolean {
    return this.wanted === 1;
  }

  /** Back to closed, the state it starts in. */
  reset(): void {
    this.position = 0;
    this.wanted = 0;
    this.place();
  }

  step(dt: number): void {
    const move = dt / TRAVEL_TIME;
    if (this.position < this.wanted) this.position = Math.min(this.wanted, this.position + move);
    else if (this.position > this.wanted) this.position = Math.max(this.wanted, this.position - move);
    else return;
    const c = this.centre();
    this.body?.setNextKinematicTranslation(c);
    this.place();
  }

  private rotation(): { x: number; y: number; z: number; w: number } {
    const half = -this.plan.heading / 2;
    return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
  }

  private centre(): Vec3Like {
    const top = this.plan.at.y + GATE.top - this.position * GATE.travel;
    return { x: this.plan.at.x, y: top - GATE.height / 2, z: this.plan.at.z };
  }

  private place(): void {
    const c = this.centre();
    this.mesh.position.set(c.x, c.y, c.z);
  }
}
