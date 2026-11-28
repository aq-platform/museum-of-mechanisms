import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import type { Group } from "three";
import type { Vec3Like } from "../audio/types";
import type { ImpulseOptions } from "../audio/engine";
import type { Metrics } from "../core/registry";
import type { RngStream } from "../core/rng";
import type { Runtime } from "../core/runtime";

export type Rapier = typeof RAPIER;
export type { Vec3Like };

/** An axis-aligned box in world coordinates. */
export interface Box3 {
  readonly min: Vec3Like;
  readonly max: Vec3Like;
}

/**
 * Where a marble passes from one stage to the next. `position` is the marble's centre on the rail,
 * `heading` is the direction of travel in the horizontal plane, as atan2(dz, dx). The track at a port is horizontal,
 * on the standard rail, and the marble moves at PORT_SPEED.
 */
export interface Port {
  readonly position: Vec3Like;
  readonly heading: number;
}

/** What the framework plays when a marble passes the exit port. Stages make any other sound through `ctx.rt.audio`. */
export interface SoundPatch {
  readonly pass: ImpulseOptions;
}

/** Where the framework puts the brass number plate, placard and pass counter. */
export interface PlateSpec {
  /** Centre of the brass plate. The placard hangs below it and the counter beside it. */
  readonly position: Vec3Like;
  /** Rotation about the vertical axis: the plate faces (sin yaw, cos yaw) in (x, z). */
  readonly yaw: number;
}

export interface MarbleHandle {
  readonly id: number;
  readonly body: RAPIER.RigidBody;
}

export interface StageContext {
  readonly rapier: Rapier;
  readonly rt: Runtime;
  readonly id: string;
  /** The stage's group in the scene. Put every mesh here. */
  readonly root: Group;
  /** The stage's own random stream, `rt.rng.stream(id)`. */
  readonly rng: RngStream;
  /** The marbles, in id order. Bodies are replaced when the world is rebuilt, so read them each step. */
  marbles(): readonly MarbleHandle[];
  /** Marbles that have passed the exit port of any stage. */
  passCount(id: string): number;
  /** Laps completed: marbles that have passed the exit of M30. */
  laps(): number;
}

export interface StageInstance {
  /**
   * Fills a new physics world with this stage's fixed and moving bodies, in their starting state. Called at start-up
   * and after every Reset all, with a world that holds nothing else yet but the stages built before this one.
   */
  build(world: RAPIER.World): void;
  /** Reset all: return moving parts (angles, timers, counts) to the starting state. Called before `build`. */
  reset?(): void;
  /** One fixed step of 1/120 s, before the world steps. Drive kinematic bodies and read the marbles here. */
  step(dt: number): void;
  /** Copies state to the meshes, once per rendered frame (less often when off-screen). */
  sync?(): void;
  /** Live numbers in SI units. */
  metrics?(): Metrics;
}

/** What `src/marble/stages/Mxx-name/index.ts` exports, as `stage`. */
export interface StageDefinition {
  /** "M01"-"M30". */
  readonly id: string;
  readonly entry: Port;
  readonly exit: Port;
  /**
   * Every place a marble of this stage may be. A marble outside every stage's volumes is lost. Each volume lies
   * inside the reserved machine cylinder (MACHINE).
   */
  readonly volumes: readonly Box3[];
  /** Where marbles may wait for more than 15 s. Only M09, M11, M13, M26 and M30 declare any. */
  readonly holdZones?: readonly Box3[];
  /** Marble centres at world start. Only M13 (1) and M30 (11) have any. */
  readonly initialMarbles?: readonly Vec3Like[];
  readonly plate: PlateSpec;
  readonly sound: SoundPatch;
  /** Builds the meshes and state, once. The strings file `src/strings/<id>.ts` must exist. */
  create(ctx: StageContext): StageInstance;
}

/** The module shape of each stage directory's index.ts. */
export interface StageModule {
  readonly stage: StageDefinition;
}
