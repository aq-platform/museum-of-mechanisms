/**
 * The visitor: a body that walks the museum under WASD input or along a route from `walkTo`, collides
 * with walls, plinths, railings and stairs, and falls onto the floor below from any pose. Runs in Node.
 */
import { Emitter } from "../core/emitter";
import { VISITOR_START, plinthOf } from "../layout";
import { getGraph } from "./graph";
import type { Point3, WalkGraph } from "./graph";
import { BODY, getWorld } from "./world";
import type { World } from "./world";

export const WALK_SPEED = 3;
const GRAVITY = 9.81;
const TERMINAL_SPEED = 30;
/** Longest physics step: shorter than the body radius at walking speed, so nothing is ever skipped. */
const MAX_SUBSTEP = 1 / 60;
const MAX_FRAME = 0.1;
const ARRIVE_DISTANCE = 0.12;
const TURN_RATE = 5;
const STUCK_SECONDS = 1.5;
const PITCH_LIMIT = 1.45;

export interface VisitorPose {
  /** World position of the feet. */
  x: number;
  y: number;
  z: number;
  /** Camera rotation about the vertical axis, as `camera.rotation.y`: looks along (-sin yaw, -cos yaw). */
  yaw: number;
  /** Camera tilt; positive looks up. */
  pitch: number;
}

/** Walking input, each axis from -1 to 1. */
export interface WalkInput {
  /** Positive walks the way the visitor is facing. */
  forward: number;
  /** Positive walks to the visitor's right. */
  strafe: number;
}

export interface WalkOptions {
  /** Turn to look at this point on arrival. */
  face?: { x: number; z: number };
}

export interface WalkEnd {
  /** True when the route was walked to its end; false when input or a blockage ended it. */
  readonly arrived: boolean;
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export class Visitor {
  readonly pose: VisitorPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  /** Fired when a route from `walkTo` ends. */
  readonly walkEnded = new Emitter<WalkEnd>();
  private vy = 0;
  private onGround = true;
  private route: Point3[] = [];
  private face: { x: number; z: number } | null = null;
  private stuckFor = 0;
  private lastDistance = Infinity;

  constructor(
    private readonly world: World = getWorld(),
    private readonly graphSource: () => WalkGraph = getGraph,
  ) {
    this.reset();
  }

  /** The visitor stands on a floor (not falling). */
  get grounded(): boolean {
    return this.onGround;
  }

  /** The visitor is following a route from `walkTo`. */
  get walking(): boolean {
    return this.route.length > 0;
  }

  /** The point the route is heading for, or null. */
  get destination(): Point3 | null {
    return this.route[this.route.length - 1] ?? null;
  }

  /** Back to the lobby start, facing the rotunda (R22). */
  reset(): void {
    this.cancelWalk();
    this.face = null;
    this.vy = 0;
    this.onGround = true;
    Object.assign(this.pose, { x: VISITOR_START.x, y: 0, z: VISITOR_START.z, yaw: VISITOR_START.yaw, pitch: 0 });
  }

  /**
   * Puts the visitor into Free roam at any pose: where the tour or Inspect left the camera. `eyeY` is the camera
   * height. A pose outside the building moves to the nearest point inside; the visitor then falls to the floor below.
   */
  enterAt(pose: { x: number; z: number; eyeY: number; yaw: number; pitch?: number }): void {
    this.cancelWalk();
    this.face = null;
    const p = this.world.clampInside(pose.x, pose.z);
    Object.assign(this.pose, {
      x: p.x,
      y: pose.eyeY - BODY.eyeHeight,
      z: p.z,
      yaw: pose.yaw,
      pitch: Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pose.pitch ?? 0)),
    });
    this.vy = 0;
    this.onGround = false;
  }

  /** Turns the view by mouse movement. */
  look(dYaw: number, dPitch: number): void {
    this.pose.yaw = wrapAngle(this.pose.yaw + dYaw);
    this.pose.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pose.pitch + dPitch));
    this.face = null;
  }

  /**
   * Starts walking to `target` along the waypoint graph. `y` is the level to arrive on and defaults to the ground
   * floor. Returns false when there is no route or the visitor is still falling. Any WASD input ends the walk.
   */
  walkTo(target: { x: number; z: number; y?: number }, options: WalkOptions = {}): boolean {
    if (!this.onGround) return false;
    const inside = this.world.clampInside(target.x, target.z);
    const level = this.world.support(inside.x, inside.z, target.y ?? 0);
    if (level === null) return false;
    const goal = { x: inside.x, y: level, z: inside.z };
    const path = this.graphSource().findPath({ x: this.pose.x, y: this.pose.y, z: this.pose.z }, goal);
    if (path === null) return false;
    this.cancelWalk();
    this.route = path;
    this.face = options.face ?? null;
    this.stuckFor = 0;
    this.lastDistance = Infinity;
    return true;
  }

  /** Walks to the standing spot in front of exhibit `id` and turns to face it. False for an unknown id or no route. */
  walkToExhibit(id: string): boolean {
    const p = plinthOf(id);
    if (p === undefined) return false;
    const spot = this.graphSource().node(id);
    return spot !== undefined && this.walkTo(spot, { face: { x: p.x, z: p.z } });
  }

  cancelWalk(): void {
    this.route = [];
  }

  /** Advances by `dt` real seconds. */
  update(dt: number, input: WalkInput = { forward: 0, strafe: 0 }): void {
    const total = Math.min(Math.max(dt, 0), MAX_FRAME);
    const n = Math.max(1, Math.ceil(total / MAX_SUBSTEP));
    for (let i = 0; i < n; i++) this.substep(total / n, input);
  }

  private substep(h: number, input: WalkInput): void {
    const pose = this.pose;
    let wx = 0;
    let wz = 0;
    if (input.forward !== 0 || input.strafe !== 0) {
      if (this.walking) this.endWalk(false);
      this.face = null;
      const len = Math.max(1, Math.hypot(input.forward, input.strafe));
      const fx = -Math.sin(pose.yaw);
      const fz = -Math.cos(pose.yaw);
      wx = ((fx * input.forward + -fz * input.strafe) / len) * WALK_SPEED;
      wz = ((fz * input.forward + fx * input.strafe) / len) * WALK_SPEED;
    } else if (this.walking) {
      [wx, wz] = this.follow(h);
    } else if (this.face !== null && this.onGround) {
      this.turnToward(this.face.x - pose.x, this.face.z - pose.z, h);
    }

    const before = { x: pose.x, z: pose.z };
    const moved = this.world.resolve(pose.x + wx * h, pose.z + wz * h, pose.y);
    pose.x = moved.x;
    pose.z = moved.z;
    if (this.onGround && this.world.support(pose.x, pose.z, pose.y) === null) {
      // Never step off the floor: stay where the visitor was.
      pose.x = before.x;
      pose.z = before.z;
    }
    this.vertical(h);
  }

  /** Steers along the route; returns the walking velocity. */
  private follow(h: number): [number, number] {
    const pose = this.pose;
    let next = this.route[0] as Point3;
    let dx = next.x - pose.x;
    let dz = next.z - pose.z;
    let d = Math.hypot(dx, dz);
    const last = this.route.length === 1;
    if (d <= ARRIVE_DISTANCE) {
      this.route.shift();
      if (last) {
        this.endWalk(true);
        return [0, 0];
      }
      next = this.route[0] as Point3;
      this.lastDistance = Infinity;
      dx = next.x - pose.x;
      dz = next.z - pose.z;
      d = Math.hypot(dx, dz);
    }
    this.stuckFor = d < this.lastDistance - 0.01 ? 0 : this.stuckFor + h;
    this.lastDistance = d;
    if (this.stuckFor > STUCK_SECONDS) {
      this.endWalk(false);
      return [0, 0];
    }
    this.turnToward(dx, dz, h);
    const speed = Math.min(WALK_SPEED, d / h);
    return [(dx / d) * speed, (dz / d) * speed];
  }

  private endWalk(arrived: boolean): void {
    this.route = [];
    this.lastDistance = Infinity;
    this.walkEnded.emit({ arrived });
  }

  private turnToward(dx: number, dz: number, h: number): void {
    if (Math.hypot(dx, dz) < 1e-6) return;
    const want = Math.atan2(-dx, -dz);
    const diff = wrapAngle(want - this.pose.yaw);
    const step = TURN_RATE * h;
    this.pose.yaw = wrapAngle(this.pose.yaw + Math.max(-step, Math.min(step, diff)));
  }

  private vertical(h: number): void {
    const pose = this.pose;
    const floor = this.world.support(pose.x, pose.z, pose.y);
    if (this.onGround) {
      if (floor !== null && pose.y - floor <= BODY.stepDown) {
        pose.y = floor;
        return;
      }
      this.onGround = false;
      this.vy = 0;
    }
    this.vy = Math.max(-TERMINAL_SPEED, this.vy - GRAVITY * h);
    const next = pose.y + this.vy * h;
    if (floor !== null && next <= floor) {
      pose.y = floor;
      this.vy = 0;
      this.onGround = true;
    } else {
      pose.y = next;
    }
  }
}
