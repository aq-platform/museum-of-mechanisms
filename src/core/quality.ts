import type { Quality } from "./params";

export interface QualitySettings {
  /** Low disables shadows (R15). */
  readonly shadows: boolean;
  readonly shadowMapSize: number;
  readonly maxPixelRatio: number;
  readonly antialias: boolean;
}

export const QUALITY_SETTINGS: Readonly<Record<Quality, QualitySettings>> = {
  low: { shadows: false, shadowMapSize: 0, maxPixelRatio: 1, antialias: false },
  medium: { shadows: true, shadowMapSize: 1024, maxPixelRatio: 1.5, antialias: true },
  high: { shadows: true, shadowMapSize: 2048, maxPixelRatio: 2, antialias: true },
};
