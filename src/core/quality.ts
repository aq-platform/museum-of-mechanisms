import { Emitter } from "./emitter";
import { QUALITIES } from "./params";
import type { Quality } from "./params";

export interface QualitySettings {
  /** Low disables shadows (R15). */
  readonly shadows: boolean;
  readonly shadowMapSize: number;
  readonly maxPixelRatio: number;
  /** Fixed when the renderer is created: the browser cannot change it afterwards. */
  readonly antialias: boolean;
}

export const QUALITY_SETTINGS: Readonly<Record<Quality, QualitySettings>> = {
  low: { shadows: false, shadowMapSize: 0, maxPixelRatio: 1, antialias: false },
  medium: { shadows: true, shadowMapSize: 1024, maxPixelRatio: 1.5, antialias: true },
  high: { shadows: true, shadowMapSize: 2048, maxPixelRatio: 2, antialias: true },
};

/** The current quality level (R15). Starts from `?quality=` and can be switched while running. */
export class QualityControl {
  private current: Quality;
  /** Emitted with the new level after every change. */
  readonly changes = new Emitter<Quality>();

  constructor(initial: Quality) {
    this.current = initial;
  }

  get level(): Quality {
    return this.current;
  }

  get settings(): QualitySettings {
    return QUALITY_SETTINGS[this.current];
  }

  /** Switches level. An unknown level or the current one changes nothing. */
  set(level: Quality): void {
    if (!QUALITIES.includes(level) || level === this.current) return;
    this.current = level;
    this.changes.emit(level);
  }
}
