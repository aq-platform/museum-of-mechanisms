import type { TimeOfDay } from "../building/daynight";
import { Emitter } from "./emitter";

/** Implemented by the building's `Lighting`. */
export interface DayNightHost {
  readonly time: TimeOfDay;
  set(time: TimeOfDay): void;
  readonly changes: Emitter<TimeOfDay>;
}

/**
 * The day and night setting as other systems see it. The building system attaches its lighting once; until
 * then the museum reads as day and `set` does nothing. The menu and the day/night button both go through it.
 */
export class DayNightState {
  private host: DayNightHost | null = null;
  readonly changes = new Emitter<TimeOfDay>();

  /** Called once by the building system. */
  attach(host: DayNightHost): void {
    if (this.host !== null) throw new Error("A lighting is already attached");
    this.host = host;
    host.changes.on((time) => {
      this.changes.emit(time);
    });
  }

  get time(): TimeOfDay {
    return this.host?.time ?? "day";
  }

  set(time: TimeOfDay): void {
    this.host?.set(time);
  }

  toggle(): void {
    this.set(this.time === "day" ? "night" : "day");
  }
}
