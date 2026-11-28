import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

/** Distance between the two shafts, in metres. */
export const CENTRE_DISTANCE = 1;
/** Pitch radius of both pulleys when the ratio is 1, in metres. */
const NEUTRAL_RADIUS = 0.2;
/** The length the belt must keep: it is the length of the belt that runs at ratio 1. */
export const BELT_LENGTH = 2 * CENTRE_DISTANCE + 2 * Math.PI * NEUTRAL_RADIUS;
export const RATIO_MIN = 0.5;
export const RATIO_MAX = 2;
/** The criterion's tolerance on belt length. */
export const LENGTH_TOLERANCE = 0.005;
/** The fastest the ratio may change, in natural-log units per second (the shift is continuous, never a jump). */
const SHIFT_RATE = 0.5;
/** One sweep cycle from 0.5 to 2 and back, in seconds. */
const SWEEP_SECONDS = 24;
const LN2 = Math.LN2;
export const INPUT_SPEED_DEFAULT = 4;

/** Length of an open belt around two pulleys of pitch radii `r1` and `r2` whose shafts are `CENTRE_DISTANCE` apart. */
export function openBeltLength(r1: number, r2: number): number {
  const d = r1 - r2;
  const phi = Math.asin(d / CENTRE_DISTANCE);
  return 2 * Math.sqrt(CENTRE_DISTANCE * CENTRE_DISTANCE - d * d) + r1 * (Math.PI + 2 * phi) + r2 * (Math.PI - 2 * phi);
}

/** The radii (driver, driven) at which a belt of constant length transmits `ratio` (output speed over input speed). */
export function radiiFor(ratio: number): { r1: number; r2: number } {
  let lo = 0.01;
  let hi = 0.9 * CENTRE_DISTANCE;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (openBeltLength(mid, mid / ratio) < BELT_LENGTH) lo = mid;
    else hi = mid;
  }
  const r1 = (lo + hi) / 2;
  return { r1, r2: r1 / ratio };
}

export interface BeltSample {
  /** In the plane of the pulleys: x along the shafts' line, y up. The driver is at x = -CENTRE_DISTANCE/2. */
  readonly x: number;
  readonly y: number;
  /** Unit direction of travel (clockwise round the loop). */
  readonly tx: number;
  readonly ty: number;
}

/** The belt's path, walked clockwise starting at the top of the driver. `at(s)` takes any arclength. */
export function beltPath(r1: number, r2: number): { length: number; at(s: number, out: { x: number; y: number; tx: number; ty: number }): void } {
  const d = r1 - r2;
  const phi = Math.asin(d / CENTRE_DISTANCE);
  const span = Math.sqrt(CENTRE_DISTANCE * CENTRE_DISTANCE - d * d);
  const arcB = r2 * (Math.PI - 2 * phi);
  const arcA = r1 * (Math.PI + 2 * phi);
  const length = 2 * span + arcA + arcB;
  const ax = -CENTRE_DISTANCE / 2;
  const bx = CENTRE_DISTANCE / 2;
  const sinP = Math.sin(phi);
  const cosP = Math.cos(phi);
  return {
    length,
    at(s0, out) {
      let s = ((s0 % length) + length) % length;
      if (s < span) {
        out.x = ax + r1 * sinP + s * cosP;
        out.y = r1 * cosP - s * sinP;
        out.tx = cosP;
        out.ty = -sinP;
        return;
      }
      s -= span;
      if (s < arcB) {
        const a = Math.PI / 2 - phi - s / r2;
        out.x = bx + r2 * Math.cos(a);
        out.y = r2 * Math.sin(a);
        out.tx = Math.sin(a);
        out.ty = -Math.cos(a);
        return;
      }
      s -= arcB;
      if (s < span) {
        out.x = bx + r2 * sinP - s * cosP;
        out.y = -r2 * cosP + s * sinP;
        out.tx = -cosP;
        out.ty = sinP;
        return;
      }
      s -= span;
      const a = -(Math.PI / 2 - phi) - s / r1;
      out.x = ax + r1 * Math.cos(a);
      out.y = r1 * Math.sin(a);
      out.tx = Math.sin(a);
      out.ty = -Math.cos(a);
    },
  };
}

/** A belt continuously variable transmission: two pulleys whose grooves open and close, and a belt that stays the same length. */
export interface BeltCvtModel extends ExhibitModel {
  /** The ratio the shift mechanism is moving towards when the sweep is off. */
  targetRatio: number;
  sweep: boolean;
  inputSpeed: number;
  readonly ratio: number;
  readonly driveRadius: number;
  readonly drivenRadius: number;
  readonly inputAngle: number;
  readonly outputAngle: number;
  /** Distance the belt has travelled, in metres. */
  readonly beltTravel: number;
}

export function createModel(rng: RngStream): BeltCvtModel {
  const travel0 = (): number => rng.range(0, 0.4);
  let lnRatio = 0;
  let phase = 0;
  let ratio = 1;
  let r1 = NEUTRAL_RADIUS;
  let r2 = NEUTRAL_RADIUS;
  let inputAngle = 0;
  let outputAngle = 0;
  let travel = travel0();
  let lengthError = 0;
  let maxLengthError = 0;
  let minRatio = 1;
  let maxRatio = 1;
  let maxStep = 0;

  const m: BeltCvtModel = {
    targetRatio: 1,
    sweep: true,
    inputSpeed: INPUT_SPEED_DEFAULT,
    get ratio() {
      return ratio;
    },
    get driveRadius() {
      return r1;
    },
    get drivenRadius() {
      return r2;
    },
    get inputAngle() {
      return inputAngle;
    },
    get outputAngle() {
      return outputAngle;
    },
    get beltTravel() {
      return travel;
    },
    step(dt) {
      let target = m.targetRatio;
      if (m.sweep) {
        phase += ((2 * Math.PI) / SWEEP_SECONDS) * dt;
        target = Math.exp(LN2 * Math.sin(phase));
      }
      target = Math.min(RATIO_MAX, Math.max(RATIO_MIN, target));
      const move = Math.max(-SHIFT_RATE * dt, Math.min(SHIFT_RATE * dt, Math.log(target) - lnRatio));
      if (move !== 0) {
        const before = ratio;
        lnRatio += move;
        ratio = Math.exp(lnRatio);
        const radii = radiiFor(ratio);
        r1 = radii.r1;
        r2 = radii.r2;
        lengthError = Math.abs(openBeltLength(r1, r2) - BELT_LENGTH) / BELT_LENGTH;
        maxLengthError = Math.max(maxLengthError, lengthError);
        minRatio = Math.min(minRatio, ratio);
        maxRatio = Math.max(maxRatio, ratio);
        maxStep = Math.max(maxStep, Math.abs(ratio - before));
      }
      inputAngle += m.inputSpeed * dt;
      outputAngle += m.inputSpeed * ratio * dt;
      travel += m.inputSpeed * r1 * dt;
    },
    reset() {
      lnRatio = 0;
      phase = 0;
      ratio = 1;
      r1 = NEUTRAL_RADIUS;
      r2 = NEUTRAL_RADIUS;
      inputAngle = 0;
      outputAngle = 0;
      travel = travel0();
      lengthError = 0;
      maxLengthError = 0;
      minRatio = 1;
      maxRatio = 1;
      maxStep = 0;
      m.targetRatio = 1;
      m.sweep = true;
      m.inputSpeed = INPUT_SPEED_DEFAULT;
    },
    get metrics(): Metrics {
      return {
        ratio,
        inputSpeed: m.inputSpeed,
        outputSpeed: m.inputSpeed * ratio,
        driveRadius: r1,
        drivenRadius: r2,
        centreDistance: CENTRE_DISTANCE,
        beltLength: openBeltLength(r1, r2),
        nominalBeltLength: BELT_LENGTH,
        beltLengthError: lengthError,
        maxBeltLengthError: maxLengthError,
        beltSpeed: m.inputSpeed * r1,
        beltTravel: travel,
        minRatio,
        maxRatio,
        maxRatioStep: maxStep,
      };
    },
    get criterion() {
      const inRange = ratio >= RATIO_MIN - 1e-9 && ratio <= RATIO_MAX + 1e-9 && minRatio >= RATIO_MIN - 1e-9 && maxRatio <= RATIO_MAX + 1e-9;
      const met = inRange && maxLengthError <= LENGTH_TOLERANCE && maxStep <= 0.02;
      return { met, detail: `ratio ${ratio.toFixed(3)} (seen ${minRatio.toFixed(3)}..${maxRatio.toFixed(3)}), belt length error ${(maxLengthError * 100).toFixed(4)} % of 0.5 %` };
    },
  };
  return m;
}
