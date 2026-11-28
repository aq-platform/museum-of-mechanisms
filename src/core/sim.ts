import type { Sphere } from "three";
import { Emitter } from "./emitter";
import type { Registry } from "./registry";
import type { Rng } from "./rng";

/** The simulation timestep: 120 Hz. Never changes. */
export const FIXED_DT = 1 / 120;
export const STEPS_PER_SECOND = 120;
export const MIN_TIME_SCALE = 0.25;
export const MAX_TIME_SCALE = 4;
/** A frame longer than this (a background tab, a debugger pause) is treated as this long. */
export const MAX_FRAME_SECONDS = 0.25;
/** Hard cap on steps in one `advance`, so a slow frame cannot snowball. */
export const MAX_STEPS_PER_ADVANCE = 1200;
/** Off-screen mechanisms sync visuals on every Nth frame. */
export const OFFSCREEN_SYNC_INTERVAL = 8;

export function clampTimeScale(x: number): number {
  return Math.min(MAX_TIME_SCALE, Math.max(MIN_TIME_SCALE, x));
}

/**
 * The fixed-step clock. Rendering frames feed real elapsed seconds to `advance`; the time scale
 * changes how many fixed steps run, never the length of a step. Every registered mechanism steps on
 * every fixed step, whether or not it is in view.
 */
export class Simulation {
  private accumulator = 0;
  private scale = 1;
  private steps = 0;
  private frames = 0;
  /** Emitted at the end of `resetAll`, after the registry and rng have been reset. */
  readonly resets = new Emitter<void>();
  /** Emitted after every mechanism has stepped and the step counter has advanced, with the fixed dt. The marble machine's physics world steps here. */
  readonly afterStep = new Emitter<number>();

  constructor(
    readonly registry: Registry,
    private readonly rng: Rng,
  ) {}

  get timeScale(): number {
    return this.scale;
  }

  /** Ignores NaN; clamps to 0.25-4. */
  setTimeScale(x: number): void {
    if (Number.isFinite(x)) this.scale = clampTimeScale(x);
  }

  /** Fixed steps run since the start or the last reset. */
  get stepCount(): number {
    return this.steps;
  }

  /** Simulated seconds since the start or the last reset. */
  get time(): number {
    return this.steps * FIXED_DT;
  }

  /** Runs exactly `n` fixed steps, ignoring the time scale. Used by tests and fast-forward. */
  stepN(n: number): void {
    for (let i = 0; i < n; i++) {
      this.registry.stepAll(FIXED_DT);
      this.steps++;
      this.afterStep.emit(FIXED_DT);
    }
  }

  /** Runs `seconds` of simulated time at the fixed step. */
  run(seconds: number): void {
    this.stepN(Math.round(seconds * STEPS_PER_SECOND));
  }

  /** Feeds `realSeconds` of wall-clock time; returns the number of fixed steps that ran. */
  advance(realSeconds: number): number {
    const dt = Math.min(Math.max(realSeconds, 0), MAX_FRAME_SECONDS);
    this.accumulator += dt * this.scale;
    let n = Math.floor(this.accumulator / FIXED_DT + 1e-9);
    if (n > MAX_STEPS_PER_ADVANCE) {
      n = MAX_STEPS_PER_ADVANCE;
      this.accumulator = 0;
    } else {
      this.accumulator = Math.max(0, this.accumulator - n * FIXED_DT);
    }
    this.stepN(n);
    return n;
  }

  /** Copies state to visuals once per rendered frame; off-screen mechanisms sync less often. */
  sync(isVisible: (bounds: Sphere) => boolean): void {
    this.frames++;
    this.registry.syncAll(isVisible, this.frames % OFFSCREEN_SYNC_INTERVAL === 0);
  }

  /** R22: random streams, every mechanism and the clock return to their starting state, then `resets` fires. */
  resetAll(): void {
    this.rng.reset();
    this.registry.resetAll();
    this.accumulator = 0;
    this.steps = 0;
    this.resets.emit();
  }
}
