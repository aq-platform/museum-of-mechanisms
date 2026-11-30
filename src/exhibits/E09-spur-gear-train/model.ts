import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import { centerDistance, gearDimensions, meshCollisions, meshedAngle } from "../../lib/parts/involute";
import type { GearDimensions } from "../../lib/parts/involute";
import type { ExhibitModel } from "../types";

/** Module of every gear, in metres: pitch diameter divided by teeth. */
export const MODULE = 0.01;
export const TEETH_MIN = 12;
export const TEETH_MAX = 40;
/** The four gears: input A drives B; B's shaft carries C, which drives output D. */
export const GEARS = ["a", "b", "c", "d"] as const;
export type GearId = (typeof GEARS)[number];
export const DEFAULT_TEETH: Readonly<Record<GearId, number>> = { a: 20, b: 36, c: 18, d: 30 };
export const SPEED_MIN = 0.5;
export const SPEED_MAX = 8;
export const SPEED_DEFAULT = 2;
/** Angles of the input gear sampled for the tooth overlap check, over one full turn. */
export const OVERLAP_SAMPLES = 360;
/** Largest relative difference between measured and tooth-count speed ratio that still counts as equal. */
export const RATIO_TOLERANCE = 1e-6;

const overlapCache = new Map<string, number>();

/** Number of the 360 sampled angles at which two meshed gears' tooth outlines overlap (cached; computed from the outlines). */
function overlapsOf(driver: number, driven: number): number {
  const key = `${driver}:${driven}`;
  let n = overlapCache.get(key);
  if (n === undefined) {
    n = meshCollisions({ teeth: driver, module: MODULE }, { teeth: driven, module: MODULE }, OVERLAP_SAMPLES).length;
    overlapCache.set(key, n);
  }
  return n;
}

export function dimensionsOf(teeth: number): GearDimensions {
  return gearDimensions({ teeth, module: MODULE });
}

/** Distance between the axes of two meshing gears of this module. */
export function distanceBetween(teethA: number, teethB: number): number {
  return centerDistance({ teeth: teethA, module: MODULE }, { teeth: teethB, module: MODULE });
}

export interface SpurTrainModel extends ExhibitModel {
  inputSpeed: number;
  readonly teeth: Readonly<Record<GearId, number>>;
  /** Changes one gear's tooth count (clamped to the range) and rechecks the meshes. */
  setTeeth(gear: GearId, count: number): void;
  /** Rotation of each gear's outline frame, in radians; tooth 0 of each lies on +x at angle 0. */
  readonly angles: Readonly<Record<GearId, number>>;
}

export function createModel(rng: RngStream): SpurTrainModel {
  const teeth: Record<GearId, number> = { ...DEFAULT_TEETH };
  const angles: Record<GearId, number> = { a: 0, b: 0, c: 0, d: 0 };
  const last: Record<GearId, number> = { a: 0, b: 0, c: 0, d: 0 };
  let inputSpeed = SPEED_DEFAULT;
  let speedB = 0;
  let speedD = 0;
  let measuredRatio = 0;
  let worstError = 0;
  let overlaps = 0;

  /** Puts B and D where the pitch circles rolling together put them, given A (and so C, which turns with B). */
  const mesh = (): void => {
    angles.b = meshedAngle(teeth.a, teeth.b, angles.a);
    angles.c = angles.b;
    angles.d = meshedAngle(teeth.c, teeth.d, angles.c);
  };
  const remember = (): void => {
    for (const g of GEARS) last[g] = angles[g];
  };
  const check = (): void => {
    overlaps = overlapsOf(teeth.a, teeth.b) + overlapsOf(teeth.c, teeth.d);
    worstError = 0;
    measuredRatio = 0;
    speedB = 0;
    speedD = 0;
  };
  const start = (): void => {
    angles.a = rng.range(0, 2 * Math.PI);
    mesh();
    remember();
    check();
  };
  start();

  const expected = (): number => (teeth.a / teeth.b) * (teeth.c / teeth.d);
  const stage1 = (): number => -teeth.a / teeth.b;

  const m: SpurTrainModel = {
    get inputSpeed() {
      return inputSpeed;
    },
    set inputSpeed(v) {
      inputSpeed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, v));
    },
    teeth,
    angles,
    setTeeth(gear, count) {
      teeth[gear] = Math.min(TEETH_MAX, Math.max(TEETH_MIN, Math.round(count)));
      mesh();
      remember();
      check();
    },
    step(dt) {
      angles.a += inputSpeed * dt;
      mesh();
      const wA = (angles.a - last.a) / dt;
      speedB = (angles.b - last.b) / dt;
      speedD = (angles.d - last.d) / dt;
      measuredRatio = speedD / wA;
      worstError = Math.max(worstError, Math.abs(measuredRatio - expected()) / expected(), Math.abs(speedB / wA - stage1()) / Math.abs(stage1()));
      remember();
    },
    reset() {
      for (const g of GEARS) teeth[g] = DEFAULT_TEETH[g];
      inputSpeed = SPEED_DEFAULT;
      start();
    },
    get metrics(): Metrics {
      return {
        teethA: teeth.a,
        teethB: teeth.b,
        teethC: teeth.c,
        teethD: teeth.d,
        module: MODULE,
        centreDistanceAB: distanceBetween(teeth.a, teeth.b),
        centreDistanceCD: distanceBetween(teeth.c, teeth.d),
        inputSpeed,
        middleSpeed: speedB,
        outputSpeed: speedD,
        speedRatio: measuredRatio,
        toothRatio: expected(),
        maxRatioError: worstError,
        pitchLineSpeed: inputSpeed * dimensionsOf(teeth.a).pitchRadius,
        inputAngle: angles.a,
        outputAngle: angles.d,
        toothOverlaps: overlaps,
        overlapSamples: OVERLAP_SAMPLES * 2,
      };
    },
    get criterion() {
      const met = overlaps === 0 && worstError <= RATIO_TOLERANCE;
      return { met, detail: `ratio ${measuredRatio.toFixed(6)} vs teeth ${expected().toFixed(6)} (worst error ${worstError.toExponential(2)}), ${overlaps} overlapping samples of ${OVERLAP_SAMPLES * 2}` };
    },
  };
  return m;
}
