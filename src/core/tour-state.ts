import { Emitter } from "./emitter";

export type TourStatus = "idle" | "running" | "paused" | "finished";

/** One visited stop. Times are simulated seconds (Simulation.time). */
export interface TourLogEntry {
  /** Stop number, 0-73. */
  readonly stop: number;
  /** The stop id "T00"-"T73". */
  readonly id: string;
  /** The exhibit or stage shown, if the stop has one. */
  readonly subject: string | null;
  readonly start: number;
  readonly end: number;
  /** Whether the subject was operating for the whole stop. */
  readonly operating: boolean;
}

/** Implemented by the guided tour system. */
export interface TourHost {
  /** Starts the tour at stop `stop` (0-73). */
  startAt(stop: number): void;
  /** Whether this host implements the requested route stop. */
  supports?(stop: number): boolean;
}

/** What `window.__museum.tour` reports. The tour system updates it; the hook reads it. */
export class TourState {
  status: TourStatus = "idle";
  currentStop: number | null = null;
  readonly log: TourLogEntry[] = [];
  private host: TourHost | null = null;
  readonly changes = new Emitter<void>();

  /** Called once by the tour system. */
  attach(host: TourHost): void {
    if (this.host !== null) throw new Error("A tour is already attached");
    this.host = host;
  }

  /** Starts the tour at `stop`. Returns false when no tour is attached. */
  startAt(stop: number): boolean {
    if (this.host === null || this.host.supports?.(stop) === false) return false;
    this.host.startAt(stop);
    return true;
  }

  /** Clears the log and returns to idle. */
  reset(): void {
    this.status = "idle";
    this.currentStop = null;
    this.log.length = 0;
    this.changes.emit();
  }
}
