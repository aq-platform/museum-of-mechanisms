import { Vector3 } from "three";
import type { Object3D } from "three";
import { EXPLODED_SECONDS, EXPLODE_BACK_SECONDS, EXPLODE_HOLD_SECONDS, EXPLODE_OUT_SECONDS, HOW_IT_WORKS_STEPS, STEP_SECONDS } from "./types";
import type { ShowpieceSpec } from "./types";

const smooth = (x: number): number => x * x * (3 - 2 * x);

/** How far apart the parts are, 0 (assembled) to 1 (fully exploded), `t` seconds into the exploded view. */
export function explodedProgress(t: number): number {
  if (t <= 0 || t >= EXPLODED_SECONDS) return 0;
  if (t < EXPLODE_OUT_SECONDS) return smooth(t / EXPLODE_OUT_SECONDS);
  if (t < EXPLODE_OUT_SECONDS + EXPLODE_HOLD_SECONDS) return 1;
  return smooth(1 - (t - EXPLODE_OUT_SECONDS - EXPLODE_HOLD_SECONDS) / EXPLODE_BACK_SECONDS);
}

interface Placed {
  readonly object: Object3D;
  readonly base: Vector3;
}

/**
 * The exploded view and how-it-works sequence of one showpiece. It never touches the view's code: it moves the objects
 * the view named as parts, and reports which parts the current step highlights.
 */
export class Showpiece {
  private readonly steps: ShowpieceSpec["steps"];
  private readonly displacement = new Map<Object3D, Vector3>();
  private placed: Placed[] = [];
  private explodedTime = -1;
  private stepTime = -1;

  /** Throws when the spec names a part the exhibit did not declare. */
  constructor(
    spec: ShowpieceSpec,
    declared: readonly string[],
    objectsOf: (partId: string) => readonly Object3D[],
  ) {
    this.steps = spec.steps;
    const known = new Set(declared);
    const check = (id: string): void => {
      if (!known.has(id)) throw new Error(`"${id}" in the showpiece spec is not a declared part`);
    };
    for (const [id, offset] of Object.entries(spec.exploded)) {
      check(id);
      for (const object of objectsOf(id)) {
        const total = this.displacement.get(object) ?? new Vector3();
        this.displacement.set(object, total.add(new Vector3(...offset)));
      }
    }
    for (const parts of spec.steps) parts.forEach(check);
  }

  /** The exploded view is separating, holding or reassembling. */
  get exploding(): boolean {
    return this.explodedTime >= 0;
  }

  get progress(): number {
    return explodedProgress(this.explodedTime);
  }

  /** 0 when the how-it-works sequence is not running, else the current step, 1 to 3. */
  get step(): number {
    return this.stepTime < 0 ? 0 : Math.min(HOW_IT_WORKS_STEPS, Math.floor(this.stepTime / STEP_SECONDS) + 1);
  }

  /** The parts the current step highlights. */
  get highlighted(): readonly string[] {
    return this.step === 0 ? [] : (this.steps[this.step - 1] ?? []);
  }

  playExploded(): void {
    if (!this.exploding) this.explodedTime = 0;
  }

  playHowItWorks(): void {
    this.stepTime = 0;
  }

  stopHowItWorks(): void {
    this.stepTime = -1;
  }

  /** Moves both timelines on by `dt` real seconds; an ended one returns to rest. */
  advance(dt: number): void {
    if (this.explodedTime >= 0) {
      this.explodedTime += dt;
      if (this.explodedTime >= EXPLODED_SECONDS) this.explodedTime = -1;
    }
    if (this.stepTime >= 0) {
      this.stepTime += dt;
      if (this.stepTime >= HOW_IT_WORKS_STEPS * STEP_SECONDS) this.stepTime = -1;
    }
  }

  /** Stops both and puts the parts back (Reset all). */
  reset(): void {
    this.explodedTime = -1;
    this.stepTime = -1;
    this.detach();
  }

  /** Puts every displaced object back where the view had it. Call before the view's `sync`, which sets its own places. */
  detach(): void {
    for (const { object, base } of this.placed) object.position.copy(base);
    this.placed = [];
  }

  /** Displaces the parts to the current progress. Call after `detach` and after the view's `sync`. */
  attach(): void {
    const progress = this.progress;
    if (progress === 0) return;
    for (const [object, offset] of this.displacement) {
      this.placed.push({ object, base: object.position.clone() });
      object.position.addScaledVector(offset, progress);
    }
  }

  /** Brings the displacement up to the current progress. */
  refresh(): void {
    if (this.placed.length === 0 && this.progress === 0) return;
    this.detach();
    this.attach();
  }
}
