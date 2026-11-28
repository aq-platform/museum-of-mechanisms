import type { Metrics } from "../../core/registry";
import type { ExhibitModel } from "../types";
import {
  APSE_CHAIN,
  CRANK_PAIR,
  METONIC_CHAIN,
  METONIC_MONTHS,
  METONIC_TURNS,
  METONIC_YEARS,
  MOON_CHAIN,
  SAROS_CHAIN,
  SAROS_MONTHS,
  SAROS_TURNS,
  chainRatio,
} from "./train";

const TAU = 2 * Math.PI;

/** Crank speed, rad/s. The default turns the year wheel 0.41 times a second, so a 19-year cycle takes 46 s. */
export const CRANK_DEFAULT = 12;
export const CRANK_MIN = 4;
export const CRANK_MAX = 40;
/** Pin offset over pin radius: the distance between the two pivots of the pin-and-slot, in units of the pin's radius. */
export const OFFSET_DEFAULT = 0.1;
export const OFFSET_MIN = 0.05;
export const OFFSET_MAX = 0.2;
/** The Moon's speed must be seen to vary by at least this factor, fastest over slowest. */
export const MIN_SPEED_VARIATION = 1.05;

/** Year wheel (b1) turns per crank turn, and the turns of each pointer per turn of the year wheel. */
export const YEAR_PER_CRANK = -chainRatio([CRANK_PAIR]);
export const MOON_PER_YEAR = chainRatio(MOON_CHAIN);
export const APSE_PER_YEAR = chainRatio(APSE_CHAIN);
export const METONIC_PER_YEAR = chainRatio(METONIC_CHAIN);
export const SAROS_PER_METONIC = chainRatio(SAROS_CHAIN);

/** Mean year and months, for turning the mechanism's turns into the calendar the dials show. */
export const DAYS_PER_YEAR = 365.2422;

export interface AntikytheraModel extends ExhibitModel {
  /** Crank speed, rad/s. */
  crankOmega: number;
  /** Pin offset over pin radius of the lunar anomaly mechanism. */
  pinOffset: number;
  /** Cumulative angles, rad. Positive turns anticlockwise seen from the front. */
  readonly crankAngle: number;
  readonly sunAngle: number;
  /** The Moon pointer: mean motion plus the pin-and-slot correction. */
  readonly moonAngle: number;
  /** The pin's angle on gear k1, which turns at the Moon's mean motion. */
  readonly pinAngle: number;
  /** The slotted arm's angle: the direction from its pivot to the pin. */
  readonly slotAngle: number;
  /** Direction, from the pin gear's axis, of the slotted arm's pivot: the apsides plate, turning once in 8.85 years. */
  readonly apseAngle: number;
  readonly metonicAngle: number;
  readonly sarosAngle: number;
  /** Mean synodic months elapsed and whole months passed. */
  readonly months: number;
  /** Fraction of the Moon's disc lit, 0 (new) to 1 (full). */
  readonly lit: number;
}

/** Angle wrapped to [-π, π]. */
function wrapPi(a: number): number {
  return a - TAU * Math.round(a / TAU);
}

/** Angle wrapped to [0, 2π). */
function wrapTau(a: number): number {
  return a - TAU * Math.floor(a / TAU);
}

export function createModel(): AntikytheraModel {
  let crankAngle = 0;
  let sun = 0;
  let sidereal = 0;
  let apse = 0;
  let moon = 0;
  let slot = 0;
  let metonic = 0;
  let saros = 0;
  let moonOmega = 0;
  let speedMin = Infinity;
  let speedMax = 0;

  const yearOmega = (): number => m.crankOmega * YEAR_PER_CRANK;

  /** Speed of the Moon pointer over the mean speed of the pin gear, from the geometry of the pin and slot. */
  const speedFactor = (anomaly: number, ratio: number): number => {
    // The slot's direction is atan2(sin φ, cos φ − ε) from the pivot, φ being the pin's angle from the pivot's direction.
    // Its rate against φ is (1 − ε cos φ) / (1 − 2ε cos φ + ε²); the pivot itself turns at `apse` rate.
    const e = m.pinOffset;
    const c = Math.cos(anomaly);
    const dPsi = (1 - e * c) / (1 - 2 * e * c + e * e);
    return ratio + dPsi * (1 - ratio);
  };

  const refresh = (): void => {
    sun = crankAngle * YEAR_PER_CRANK;
    sidereal = sun * MOON_PER_YEAR;
    apse = sun * APSE_PER_YEAR;
    const phi = sidereal - apse;
    const e = m.pinOffset;
    const psi = Math.atan2(Math.sin(phi), Math.cos(phi) - e);
    const correction = wrapPi(psi - phi);
    moon = sidereal + correction;
    slot = apse + psi;
    metonic = sun * METONIC_PER_YEAR;
    saros = metonic * SAROS_PER_METONIC;
    // Moon speed over the speed of its mean motion, by the chain rule on the model's own angles.
    const apseOverMoon = APSE_PER_YEAR / MOON_PER_YEAR;
    moonOmega = yearOmega() * MOON_PER_YEAR * speedFactor(phi, apseOverMoon);
  };

  const m: AntikytheraModel = {
    crankOmega: CRANK_DEFAULT,
    pinOffset: OFFSET_DEFAULT,
    get crankAngle() {
      return crankAngle;
    },
    get sunAngle() {
      return sun;
    },
    get moonAngle() {
      return moon;
    },
    get pinAngle() {
      return sidereal;
    },
    get slotAngle() {
      return slot;
    },
    get apseAngle() {
      return apse;
    },
    get metonicAngle() {
      return metonic;
    },
    get sarosAngle() {
      return saros;
    },
    get months() {
      return (sidereal - sun) / TAU;
    },
    get lit() {
      return (1 - Math.cos(moon - sun)) / 2;
    },
    step(dt) {
      crankAngle += m.crankOmega * dt;
      refresh();
      const meanOmega = yearOmega() * MOON_PER_YEAR;
      const ratio = meanOmega > 0 ? moonOmega / meanOmega : 1;
      if (ratio < speedMin) speedMin = ratio;
      if (ratio > speedMax) speedMax = ratio;
    },
    reset() {
      m.crankOmega = CRANK_DEFAULT;
      m.pinOffset = OFFSET_DEFAULT;
      crankAngle = 0;
      speedMin = Infinity;
      speedMax = 0;
      refresh();
    },
    get metrics(): Metrics {
      const years = sun / TAU;
      const months = (sidereal - sun) / TAU;
      const metonicTurns = metonic / TAU;
      const sarosTurns = saros / TAU;
      return {
        crankOmega: m.crankOmega,
        crankAngle,
        yearOmega: yearOmega(),
        years,
        days: years * DAYS_PER_YEAR,
        sunAngle: wrapTau(sun),
        moonAngle: wrapTau(moon),
        moonMeanAngle: wrapTau(sidereal),
        moonAnomaly: wrapPi(moon - sidereal),
        moonOmega,
        moonOmegaMean: yearOmega() * MOON_PER_YEAR,
        moonSpeedVariation: speedMax > 0 && Number.isFinite(speedMin) ? speedMax / speedMin : 1,
        pinOffset: m.pinOffset,
        moonPhaseAngle: wrapTau(moon - sun),
        moonLit: (1 - Math.cos(moon - sun)) / 2,
        months,
        metonicAngle: wrapTau(metonic),
        metonicTurns,
        metonicMonths: metonicTurns * (METONIC_MONTHS / METONIC_TURNS),
        monthsPerMetonicCycle: metonicTurns > 0 ? (months * METONIC_TURNS) / metonicTurns : METONIC_MONTHS,
        metonicCycles: Math.floor(years / METONIC_YEARS),
        sarosAngle: wrapTau(saros),
        sarosTurns,
        sarosMonths: sarosTurns * (SAROS_MONTHS / SAROS_TURNS),
        monthsPerSarosCycle: sarosTurns > 0 ? (months * SAROS_TURNS) / sarosTurns : SAROS_MONTHS,
        sarosCycles: Math.floor(months / SAROS_MONTHS),
      };
    },
    get criterion() {
      const x = m.metrics as Record<string, number>;
      const metonicOk = Math.abs((x.monthsPerMetonicCycle ?? 0) - METONIC_MONTHS) < 1e-6;
      const sarosOk = Math.abs((x.monthsPerSarosCycle ?? 0) - SAROS_MONTHS) < 1e-6;
      // The Moon's lit fraction follows the pointer's elongation from the Sun, which is the mean elongation plus the correction.
      const phaseOk = Math.abs((moon - sun) / TAU - m.months) < 0.1;
      const variation = x.moonSpeedVariation ?? 1;
      return {
        met: metonicOk && sarosOk && phaseOk && variation >= MIN_SPEED_VARIATION,
        detail: `${x.monthsPerMetonicCycle?.toFixed(6)} months per Metonic cycle (need ${METONIC_MONTHS}), ${x.monthsPerSarosCycle?.toFixed(6)} per Saros (need ${SAROS_MONTHS}), Moon speed varies ${variation.toFixed(3)}× (need ${MIN_SPEED_VARIATION}), phase ${phaseOk ? "tracks" : "drifts from"} the months`,
      };
    },
  };

  refresh();
  return m;
}
