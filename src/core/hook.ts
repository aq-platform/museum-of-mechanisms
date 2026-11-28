import { EXHIBITS, STAGES, isExhibitId, isStageId, parseTourStop } from "../catalog";
import type { Metrics } from "./registry";
import type { MarbleInfo } from "./marble-state";
import type { Runtime } from "./runtime";
import type { TourLogEntry, TourStatus } from "./tour-state";

export interface ExhibitInfo {
  readonly id: string;
  readonly name: string;
  /** Operating: registered, not paused, and its step has not thrown. */
  readonly running: boolean;
  /** The live numbers named in the exhibit's criterion, in SI units. Empty when unbuilt. */
  readonly metrics: Metrics;
}

export interface StageInfo {
  readonly id: string;
  readonly name: string;
  readonly passCount: number;
}

/** The inspection hook, `window.__museum` (spec section 2). Every property is read live. */
export interface MuseumHook {
  /** True once loading is complete. */
  ready: boolean;
  readonly exhibits: readonly ExhibitInfo[];
  readonly marble: {
    readonly stages: readonly StageInfo[];
    readonly marbles: readonly MarbleInfo[];
    readonly lostCount: number;
  };
  readonly tour: {
    readonly status: TourStatus;
    readonly currentStop: number | null;
    readonly log: readonly TourLogEntry[];
  };
  /** E or M id: Inspect that item. T id: start the tour at that stop. Returns false for an unknown id. */
  goTo(id: string): boolean;
  setTimeScale(x: number): void;
  resetAll(): void;
}

declare global {
  interface Window {
    __museum?: MuseumHook;
  }
}

export function createHook(rt: Runtime): MuseumHook {
  return {
    ready: false,
    get exhibits() {
      return EXHIBITS.map((e) => ({
        id: e.id,
        name: rt.strings.itemName(e.id),
        running: rt.registry.isOperating(e.id),
        metrics: rt.registry.metrics(e.id),
      }));
    },
    marble: {
      get stages() {
        return STAGES.map((s) => ({ id: s.id, name: rt.strings.itemName(s.id), passCount: rt.registry.passCount(s.id) }));
      },
      get marbles() {
        return rt.marble.marbles();
      },
      get lostCount() {
        return rt.marble.lostCount();
      },
    },
    tour: {
      get status() {
        return rt.tour.status;
      },
      get currentStop() {
        return rt.tour.currentStop;
      },
      get log() {
        return rt.tour.log;
      },
    },
    goTo(id) {
      if (isExhibitId(id) || isStageId(id)) {
        rt.mode.inspect(id);
        return true;
      }
      const stop = parseTourStop(id);
      return stop !== null && rt.tour.startAt(stop);
    },
    setTimeScale(x) {
      rt.sim.setTimeScale(x);
    },
    resetAll() {
      rt.resetAll();
    },
  };
}

/** Publishes the hook as `window.__museum`. */
export function installHook(target: Window, rt: Runtime): MuseumHook {
  const hook = createHook(rt);
  target.__museum = hook;
  return hook;
}
