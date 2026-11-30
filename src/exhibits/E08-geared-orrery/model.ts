import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";
import { PLANET_IDS, TRAINS, realRatio } from "./train";
import type { PlanetId } from "./train";

export const YEAR_DEFAULT = 10;
export const YEAR_MIN = 4;
export const YEAR_MAX = 30;
export const FOCUS_DEFAULT: PlanetId = "mars";
/** Each measured period ratio must be within this fraction of the real one (criterion). */
export const RATIO_TOLERANCE = 0.01;
/** Earth must have turned this far before the ratios count as measured: one year. */
const MEASURED_TRAVEL = 2 * Math.PI;

export interface OrreryModel extends ExhibitModel {
  /** Seconds one turn of Earth's shaft takes. */
  yearSeconds: number;
  /** Runs the crank backwards: every planet turns the other way. */
  reversed: boolean;
  /** The planet the readouts follow. */
  focus: PlanetId;
  /** Signed angle of Earth's main shaft, rad. */
  readonly earthAngle: number;
  /** Total angle Earth's shaft has turned through in either direction, rad. */
  readonly earthTravel: number;
  /** Signed angle of each counter shaft (the b and c gears), rad, in the order of `PLANET_IDS`. */
  readonly counterAngles: readonly number[];
  /** Signed angle of each planet's tube (the e gear and the arm), rad. */
  readonly tubeAngles: readonly number[];
  /** Total angle each tube has turned through, rad. */
  readonly tubeTravel: readonly number[];
}

export function createModel(_rng: RngStream): OrreryModel {
  let yearSeconds = YEAR_DEFAULT;
  let reversed = false;
  let focus: PlanetId = FOCUS_DEFAULT;
  let earthAngle = 0;
  let earthTravel = 0;
  const counter = TRAINS.map(() => 0);
  const tube = TRAINS.map(() => 0);
  const travel = TRAINS.map(() => 0);

  /** Measured period of planet `i` over Earth's: Earth's travel per turn of the planet's tube. 0 until it has moved. */
  const ratioOf = (i: number): number => ((travel[i] ?? 0) > 0 ? earthTravel / (travel[i] as number) : 0);
  const errorOf = (i: number): number => {
    const measured = ratioOf(i);
    const real = realRatio(TRAINS[i] as (typeof TRAINS)[number]);
    return measured === 0 ? 1 : Math.abs(measured / real - 1);
  };
  const focusIndex = (): number => PLANET_IDS.indexOf(focus);
  const measured = (): boolean => earthTravel >= MEASURED_TRAVEL;
  const worst = (): number => Math.max(...TRAINS.map((_, i) => errorOf(i)));

  return {
    get yearSeconds() {
      return yearSeconds;
    },
    set yearSeconds(v: number) {
      yearSeconds = Math.min(YEAR_MAX, Math.max(YEAR_MIN, v));
    },
    get reversed() {
      return reversed;
    },
    set reversed(v: boolean) {
      reversed = v;
    },
    get focus() {
      return focus;
    },
    set focus(v: PlanetId) {
      focus = v;
    },
    get earthAngle() {
      return earthAngle;
    },
    get earthTravel() {
      return earthTravel;
    },
    get counterAngles() {
      return counter;
    },
    get tubeAngles() {
      return tube;
    },
    get tubeTravel() {
      return travel;
    },
    step(dt) {
      const turn = ((reversed ? -1 : 1) * 2 * Math.PI * dt) / yearSeconds;
      earthAngle += turn;
      earthTravel += Math.abs(turn);
      for (let i = 0; i < TRAINS.length; i++) {
        const t = TRAINS[i] as (typeof TRAINS)[number];
        // Each external mesh reverses the turn and scales it by driver teeth over driven teeth.
        const viaCounter = (-t.a / t.b) * turn;
        const viaTube = (-t.c / t.e) * viaCounter;
        counter[i] = (counter[i] as number) + viaCounter;
        tube[i] = (tube[i] as number) + viaTube;
        travel[i] = (travel[i] as number) + Math.abs(viaTube);
      }
    },
    reset() {
      yearSeconds = YEAR_DEFAULT;
      reversed = false;
      focus = FOCUS_DEFAULT;
      earthAngle = 0;
      earthTravel = 0;
      counter.fill(0);
      tube.fill(0);
      travel.fill(0);
    },
    get metrics(): Metrics {
      const f = focusIndex();
      const out: Record<string, number | boolean> = {
        yearSeconds,
        reversed,
        earthTurns: earthTravel / (2 * Math.PI),
        measured: measured(),
        ratioTolerance: RATIO_TOLERANCE,
        worstRatioError: worst(),
        focusPeriodRatio: ratioOf(f),
        focusRealRatio: realRatio(TRAINS[f] as (typeof TRAINS)[number]),
        focusRatioError: errorOf(f),
        focusPeriod: ratioOf(f) * yearSeconds,
      };
      TRAINS.forEach((t, i) => {
        out[`${t.id}PeriodRatio`] = ratioOf(i);
        out[`${t.id}RealRatio`] = realRatio(t);
        out[`${t.id}RatioError`] = errorOf(i);
      });
      return out;
    },
    get criterion() {
      const met = measured() && worst() <= RATIO_TOLERANCE;
      const detail = TRAINS.map((t, i) => `${t.id} ${ratioOf(i).toFixed(4)} vs ${realRatio(t).toFixed(4)}`).join(", ");
      return { met, detail: `${measured() ? "" : "not yet measured; "}${detail}` };
    },
  };
}
