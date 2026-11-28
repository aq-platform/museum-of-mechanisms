import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

/** How the two yokes on the intermediate shaft of the double joint are set: in one plane, or a quarter turn apart. */
export type Phasing = "inPhase" | "quarterTurn";

export interface UniversalJointModel extends ExhibitModel {
  /** Angle between the shafts at each joint, radians. The double joint bends both joints by the same angle. */
  bend: number;
  /** Input shaft speed, rad/s. */
  inputSpeed: number;
  phasing: Phasing;
  /** Input shaft angle, radians, wrapped to [0, 2π). */
  readonly inputAngle: number;
  /** Angles of the three driven shafts, radians, continuous (not wrapped). */
  readonly singleAngle: number;
  readonly middleAngle: number;
  readonly doubleAngle: number;
  /** Input shaft angle, continuous. */
  readonly inputTotal: number;
  /** Offset of the second yoke pair on the intermediate shaft, radians: 0 when correctly phased. */
  readonly phaseOffset: number;
  /** Quarter turns completed by the input, by the single joint's output and by the double joint's output (for ticking sounds). */
  readonly quarters: Readonly<{ input: number; single: number; double: number }>;
  /** The measured output speed ratio (output / input) of both joints per 5° of input angle, filled as the shaft turns past. */
  readonly curve: Readonly<{ single: Float64Array; double: Float64Array; filled: Uint8Array }>;
  /** Increases whenever the curve gains a point or is cleared. */
  readonly curveRevision: number;
}

export const CURVE_BINS = 72;
export const DEFAULT_BEND = Math.PI / 6;
export const MAX_BEND = Math.PI / 4;
export const DEFAULT_INPUT_SPEED = 3;
const TAU = 2 * Math.PI;
const HALF_PI = Math.PI / 2;
/** How closely the measured speeds must follow the formulas for the criterion to hold. */
const MODEL_TOLERANCE = 1e-3;
/** The double joint's speed may fluctuate by at most this fraction when correctly phased (spec E21). */
export const CANCEL_LIMIT = 0.005;

/** One Cardan joint: the output angle for an input angle, tan(out) = cos(bend) · tan(in), kept continuous. */
function joint(angle: number, bend: number): number {
  const principal = Math.atan2(Math.cos(bend) * Math.sin(angle), Math.cos(angle));
  return principal + TAU * Math.round((angle - principal) / TAU);
}

/** The speed ratio of one joint at an input angle: cos(bend) / (1 - sin²(bend) sin²(in)). */
export function jointRatio(angle: number, bend: number): number {
  const s = Math.sin(bend) * Math.sin(angle);
  return Math.cos(bend) / (1 - s * s);
}

const wrap = (angle: number): number => angle - TAU * Math.floor(angle / TAU);

interface Window {
  min: number;
  max: number;
  count: number;
}

const emptyWindow = (): Window => ({ min: Infinity, max: -Infinity, count: 0 });

function take(w: Window, v: number): void {
  if (v < w.min) w.min = v;
  if (v > w.max) w.max = v;
  w.count++;
}

export function createModel(_rng: RngStream): UniversalJointModel {
  const curve = { single: new Float64Array(CURVE_BINS), double: new Float64Array(CURVE_BINS), filled: new Uint8Array(CURVE_BINS) };
  let bend = DEFAULT_BEND;
  let phasing: Phasing = "inPhase";
  let theta = 0;
  let single = 0;
  let middle = 0;
  let double = 0;
  let singleRatio = 0;
  let doubleRatio = 0;
  let inputSpeed = DEFAULT_INPUT_SPEED;
  let time = 0;
  let curveRevision = 0;
  let lastBin = -1;
  let revolution = 0;
  let singleError = 0;
  let doubleError = 0;
  const quarters = { input: 0, single: 0, double: 0 };
  // Speeds are measured over the last revolution of the input shaft; the one in progress is used until one completes.
  let doneSingle = emptyWindow();
  let doneDouble = emptyWindow();
  let runSingle = emptyWindow();
  let runDouble = emptyWindow();

  const offset = (): number => (phasing === "inPhase" ? 0 : HALF_PI);

  /** The output angles of the single joint, of the double joint's intermediate shaft (the same relation) and of its output. */
  function outputs(angle: number): [number, number, number] {
    const m = joint(angle, bend);
    const d = joint(m + HALF_PI + offset(), bend) - HALF_PI - offset();
    return [m, m, d];
  }

  /** Starts the measurement and the plotted curve over, after a change of bend or phasing. */
  function restart(): void {
    [single, middle, double] = outputs(theta);
    singleRatio = jointRatio(theta, bend);
    doubleRatio = singleRatio * jointRatio(middle + HALF_PI + offset(), bend);
    curve.filled.fill(0);
    curveRevision++;
    lastBin = -1;
    revolution = Math.floor(theta / TAU);
    doneSingle = emptyWindow();
    doneDouble = emptyWindow();
    runSingle = emptyWindow();
    runDouble = emptyWindow();
    singleError = 0;
    doubleError = 0;
    quarters.input = Math.floor(theta / HALF_PI);
    quarters.single = Math.floor(single / HALF_PI);
    quarters.double = Math.floor(double / HALF_PI);
  }

  const shown = (done: Window, run: Window): Window => (done.count > 0 ? done : run);
  const fluctuation = (w: Window): number => (w.count === 0 ? 0 : (w.max - w.min) / ((w.max + w.min) / 2));

  const model: UniversalJointModel = {
    curve,
    get bend() {
      return bend;
    },
    set bend(v: number) {
      const next = Math.min(MAX_BEND, Math.max(0, v));
      if (next === bend) return;
      bend = next;
      restart();
    },
    get phasing() {
      return phasing;
    },
    set phasing(v: Phasing) {
      if (v === phasing) return;
      phasing = v;
      restart();
    },
    get inputSpeed() {
      return inputSpeed;
    },
    set inputSpeed(v: number) {
      inputSpeed = v;
    },
    get inputAngle() {
      return wrap(theta);
    },
    get inputTotal() {
      return theta;
    },
    get singleAngle() {
      return single;
    },
    get middleAngle() {
      return middle;
    },
    get doubleAngle() {
      return double;
    },
    get phaseOffset() {
      return offset();
    },
    quarters,
    get curveRevision() {
      return curveRevision;
    },
    step(dt) {
      const before = theta;
      const s0 = single;
      const d0 = double;
      theta += inputSpeed * dt;
      time += dt;
      [single, middle, double] = outputs(theta);
      const din = theta - before;
      singleRatio = (single - s0) / din;
      doubleRatio = (double - d0) / din;
      // What the formulas say the speed is at the middle of this step.
      const mid = (theta + before) / 2;
      const formulaSingle = jointRatio(mid, bend);
      const formulaDouble = formulaSingle * jointRatio(joint(mid, bend) + HALF_PI + offset(), bend);
      singleError = Math.max(singleError, Math.abs(singleRatio - formulaSingle) / formulaSingle);
      doubleError = Math.max(doubleError, Math.abs(doubleRatio - formulaDouble) / formulaDouble);

      const turns = Math.floor(theta / TAU);
      if (turns !== revolution) {
        revolution = turns;
        doneSingle = runSingle;
        doneDouble = runDouble;
        runSingle = emptyWindow();
        runDouble = emptyWindow();
      }
      take(runSingle, singleRatio);
      take(runDouble, doubleRatio);

      const bin = Math.floor((wrap(mid) / TAU) * CURVE_BINS) % CURVE_BINS;
      if (bin !== lastBin) {
        lastBin = bin;
        curve.single[bin] = singleRatio;
        curve.double[bin] = doubleRatio;
        curve.filled[bin] = 1;
        curveRevision++;
      }
      quarters.input = Math.floor(theta / HALF_PI);
      quarters.single = Math.floor(single / HALF_PI);
      quarters.double = Math.floor(double / HALF_PI);
    },
    reset() {
      bend = DEFAULT_BEND;
      phasing = "inPhase";
      inputSpeed = DEFAULT_INPUT_SPEED;
      theta = 0;
      time = 0;
      restart();
    },
    get metrics(): Metrics {
      const s = shown(doneSingle, runSingle);
      const d = shown(doneDouble, runDouble);
      return {
        bendAngle: bend,
        phaseOffset: offset(),
        correctPhasing: phasing === "inPhase",
        inputSpeed,
        inputAngle: wrap(theta),
        singleOutputAngle: wrap(single),
        middleAngle: wrap(middle),
        doubleOutputAngle: wrap(double),
        singleOutputSpeed: singleRatio * inputSpeed,
        doubleOutputSpeed: doubleRatio * inputSpeed,
        singleSpeedRatio: singleRatio,
        doubleSpeedRatio: doubleRatio,
        singleSpeedMin: s.count === 0 ? singleRatio : s.min,
        singleSpeedMax: s.count === 0 ? singleRatio : s.max,
        doubleSpeedMin: d.count === 0 ? doubleRatio : d.min,
        doubleSpeedMax: d.count === 0 ? doubleRatio : d.max,
        predictedSingleMin: Math.cos(bend),
        predictedSingleMax: 1 / Math.cos(bend),
        singleFluctuation: fluctuation(s),
        doubleFluctuation: fluctuation(d),
        singleModelError: singleError,
        doubleModelError: doubleError,
        revolutions: theta / TAU,
        time,
      };
    },
    get criterion() {
      const d = shown(doneDouble, runDouble);
      const fluct = fluctuation(d);
      const follows = singleError < MODEL_TOLERANCE && doubleError < MODEL_TOLERANCE;
      const cancels = phasing !== "inPhase" || fluct < CANCEL_LIMIT;
      return {
        met: follows && cancels,
        detail: `single error ${singleError.toExponential(1)}, double error ${doubleError.toExponential(1)}, ${phasing} double fluctuation ${(fluct * 100).toFixed(3)} %`,
      };
    },
  };
  model.reset();
  return model;
}
