import type { Sphere } from "three";
import { EXHIBITS, STAGES, isExhibitId, isStageId } from "../catalog";

export type MetricValue = number | string | boolean | readonly number[];
export type Metrics = Record<string, MetricValue>;

/** What an exhibit or marble machine stage registers with the simulation. */
export interface Mechanism {
  /** An exhibit id (E01-E40) or stage id (M01-M30). */
  readonly id: string;
  /** Advances the mechanism by one fixed step (dt is always 1/120 s). Never throttled. */
  step(dt: number): void;
  /** Returns the mechanism to its starting state. */
  reset?(): void;
  /** Copies state to the scene graph. Called every frame while in view, less often when off-screen. */
  sync?(): void;
  /** Optional presentation action when an operating subject starts its tour dwell. */
  onTourDwell?(): void;
  /** Live numbers named in the exhibit's criterion, in SI units. */
  metrics?(): Metrics;
  /** Stages: how many marbles have passed. */
  passCount?(): number;
  /** World-space bounding sphere, used to decide whether the mechanism is in view. */
  readonly bounds?: Sphere;
}

export type ItemStatus = "running" | "paused" | "notOperating";

interface Entry {
  readonly mech: Mechanism;
  paused: boolean;
  error: unknown;
}

const ORDER: readonly string[] = [...EXHIBITS.map((e) => e.id), ...STAGES.map((s) => s.id)];

/** Exhibits and stages that have been built and registered. Iteration is always in catalog order. */
export class Registry {
  private readonly entries = new Map<string, Entry>();
  private ordered: Entry[] = [];

  register(mech: Mechanism): void {
    if (!isExhibitId(mech.id) && !isStageId(mech.id)) throw new Error(`Cannot register unknown item "${mech.id}"`);
    if (this.entries.has(mech.id)) throw new Error(`"${mech.id}" is already registered`);
    this.entries.set(mech.id, { mech, paused: false, error: null });
    this.ordered = ORDER.flatMap((id) => {
      const e = this.entries.get(id);
      return e === undefined ? [] : [e];
    });
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  /** Registered mechanisms in catalog order. */
  list(): readonly Mechanism[] {
    return this.ordered.map((e) => e.mech);
  }

  setPaused(id: string, paused: boolean): void {
    const e = this.entries.get(id);
    if (e !== undefined) e.paused = paused;
  }

  isPaused(id: string): boolean {
    return this.entries.get(id)?.paused ?? false;
  }

  /** The error thrown by the mechanism's step or sync, or null. */
  error(id: string): unknown {
    return this.entries.get(id)?.error ?? null;
  }

  /** Operating: registered, not paused, and step has not thrown. */
  isOperating(id: string): boolean {
    const e = this.entries.get(id);
    return e !== undefined && !e.paused && e.error === null;
  }

  status(id: string): ItemStatus {
    const e = this.entries.get(id);
    if (e === undefined || e.error !== null) return "notOperating";
    return e.paused ? "paused" : "running";
  }

  metrics(id: string): Metrics {
    const mech = this.entries.get(id)?.mech;
    return mech?.metrics === undefined ? {} : { ...mech.metrics() };
  }

  passCount(id: string): number {
    const mech = this.entries.get(id)?.mech;
    return mech?.passCount?.() ?? 0;
  }

  /** Steps every operating mechanism once. A throw marks that mechanism not operating and stops its steps. */
  stepAll(dt: number): void {
    for (const e of this.ordered) {
      if (e.paused || e.error !== null) continue;
      try {
        e.mech.step(dt);
      } catch (err) {
        this.fail(e, err);
      }
    }
  }

  /** Calls sync on mechanisms: every time if in view, only when `offscreenTurn` is true if not. */
  syncAll(isVisible: (bounds: Sphere) => boolean, offscreenTurn: boolean): void {
    for (const e of this.ordered) {
      const sync = e.mech.sync;
      if (sync === undefined || e.error !== null) continue;
      const bounds = e.mech.bounds;
      if (bounds !== undefined && !offscreenTurn && !isVisible(bounds)) continue;
      try {
        sync.call(e.mech);
      } catch (err) {
        this.fail(e, err);
      }
    }
  }

  /** Resets every registered mechanism and clears its paused and error state. */
  resetAll(): void {
    for (const e of this.ordered) {
      e.paused = false;
      e.error = null;
      try {
        e.mech.reset?.();
      } catch (err) {
        this.fail(e, err);
      }
    }
  }

  private fail(e: Entry, err: unknown): void {
    e.error = err ?? new Error("unknown failure");
    console.error(`${e.mech.id} stopped:`, err);
  }
}
