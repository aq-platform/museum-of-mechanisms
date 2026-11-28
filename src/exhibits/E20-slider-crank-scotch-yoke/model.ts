import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import { PlotSeries } from "../../lib/parts/plot-data";
import type { ExhibitModel } from "../types";

const TWO_PI = 2 * Math.PI;

export const DEFAULTS = { crankRadius: 0.15, rodLength: 0.45, crankSpeed: 3 };
export const LIMITS = {
  crankRadius: { min: 0.08, max: 0.2 },
  rodLength: { min: 0.3, max: 0.6 },
  crankSpeed: { min: 0.5, max: 8 },
} as const;

/** The curves keep this many points: a little over one turn at the finest sampling. */
export const CURVE_POINTS = 480;
/** A point is recorded each time the crank has turned this much. */
const CURVE_STEP = TWO_PI / 240;
/** The least samples and the least spread of crank angles a sinusoid fit needs. */
const MIN_SAMPLES = 24;
const MIN_SPREAD = 0.02;
/** The yoke curve counts as a pure sinusoid when its fit leaves less than this fraction of the crank radius unexplained. */
export const SINUSOID_TOLERANCE = 1e-6;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Running sums for the least-squares fit y ≈ a + b cos θ + c sin θ of one curve against the crank angle. */
interface Fit {
  y: number;
  yc: number;
  ys: number;
  yy: number;
}

interface Turn {
  n: number;
  c: number;
  s: number;
  cc: number;
  cs: number;
  ss: number;
  slider: Fit;
  yoke: Fit;
}

const emptyFit = (): Fit => ({ y: 0, yc: 0, ys: 0, yy: 0 });
const emptyTurn = (): Turn => ({ n: 0, c: 0, s: 0, cc: 0, cs: 0, ss: 0, slider: emptyFit(), yoke: emptyFit() });

/** Root-mean-square distance of a curve from its best sinusoid of the crank angle, over the turn; NaN if the angles are too bunched. */
function deviation(w: Turn, f: Fit): number {
  const { n, c, s, cc, cs, ss } = w;
  // Normal equations [n c s; c cc cs; s cs ss] β = [y yc ys], solved by Cramer's rule.
  const det = n * (cc * ss - cs * cs) - c * (c * ss - cs * s) + s * (c * cs - cc * s);
  if (!(det > MIN_SPREAD * n * n * n)) return Number.NaN;
  const a = (f.y * (cc * ss - cs * cs) - c * (f.yc * ss - cs * f.ys) + s * (f.yc * cs - cc * f.ys)) / det;
  const b = (n * (f.yc * ss - cs * f.ys) - f.y * (c * ss - cs * s) + s * (c * f.ys - f.yc * s)) / det;
  const g = (n * (cc * f.ys - f.yc * cs) - c * (c * f.ys - f.yc * s) + f.y * (c * cs - cc * s)) / det;
  const explained = a * f.y + b * f.yc + g * f.ys;
  return Math.sqrt(Math.max(0, f.yy - explained) / n);
}

/**
 * A slider-crank and a scotch yoke driven by the same crank. The connecting rod makes the slider's displacement
 * x = r cos θ + √(l² − r² sin² θ) − l, which is not a sinusoid; the yoke's slot turns the crank pin's sideways motion
 * into y = r cos θ exactly. The model steps both and checks each curve against its best-fitting sinusoid.
 */
export interface SliderYokeModel extends ExhibitModel {
  /** Crank radius and rod length, m. Setting either restarts the sinusoid analysis. */
  crankRadius: number;
  rodLength: number;
  /** Crank speed, rad/s. */
  crankSpeed: number;
  /** Crank angle, rad, wrapped to [0, 2π). */
  readonly angle: number;
  /** Displacement of the slider piston and of the yoke from the midpoint of its stroke curve, m (the plotted curves). */
  readonly sliderDisplacement: number;
  readonly yokeDisplacement: number;
  /** Angle of the connecting rod from the line of travel, rad. */
  readonly rodAngle: number;
  /** Dead-centre passes of the pistons since the start. */
  readonly strokes: number;
  /** Increases whenever a point was added to the curves. */
  readonly curveRevision: number;
  /** The two plotted curves: displacement (m) against crank turns. */
  readonly sliderCurve: PlotSeries;
  readonly yokeCurve: PlotSeries;
}

export function createModel(rng: RngStream): SliderYokeModel {
  const phase0 = (): number => rng.range(0, TWO_PI);
  let theta = phase0();
  let strokes = 0;
  let revision = 0;
  let nextPoint = theta + CURVE_STEP;
  let turn = emptyTurn();
  let turnEnd = (Math.floor(theta / TWO_PI) + 1) * TWO_PI;
  // The analysis of the last finished turn: relative deviations of both curves, and the samples behind it.
  let done: { samples: number; slider: number; yoke: number } | null = null;
  const sliderCurve = new PlotSeries("slider", "#e8b04a", CURVE_POINTS);
  const yokeCurve = new PlotSeries("yoke", "#6ec3ff", CURVE_POINTS);
  const state = { r: DEFAULTS.crankRadius, l: DEFAULTS.rodLength, omega: DEFAULTS.crankSpeed };
  let sliderX = 0;
  let yokeX = 0;
  let rod = 0;
  let live: { samples: number; slider: number; yoke: number } | null = null;
  let liveAt = -1;

  const slide = (angle: number): number => state.r * Math.cos(angle) + Math.sqrt(state.l * state.l - (state.r * Math.sin(angle)) ** 2) - state.l;
  const pose = (): void => {
    const sin = Math.sin(theta);
    sliderX = slide(theta);
    yokeX = state.r * Math.cos(theta);
    rod = Math.asin((state.r * sin) / state.l);
  };
  pose();

  const restart = (): void => {
    turn = emptyTurn();
    turnEnd = (Math.floor(theta / TWO_PI) + 1) * TWO_PI;
    done = null;
    live = null;
    liveAt = -1;
    sliderCurve.clear();
    yokeCurve.clear();
    nextPoint = theta + CURVE_STEP;
    revision++;
  };

  const analyse = (w: Turn): { samples: number; slider: number; yoke: number } | null => {
    if (w.n < MIN_SAMPLES) return null;
    const slider = deviation(w, w.slider);
    const yoke = deviation(w, w.yoke);
    if (Number.isNaN(slider) || Number.isNaN(yoke)) return null;
    return { samples: w.n, slider: slider / state.r, yoke: yoke / state.r };
  };
  /** The finished turn's analysis, or the turn in progress until the first one is done. */
  const analysis = (): { samples: number; slider: number; yoke: number } | null => {
    if (done !== null) return done;
    if (liveAt !== turn.n) {
      liveAt = turn.n;
      live = analyse(turn);
    }
    return live;
  };

  const m: SliderYokeModel = {
    get crankRadius() {
      return state.r;
    },
    set crankRadius(v: number) {
      state.r = clamp(v, LIMITS.crankRadius.min, LIMITS.crankRadius.max);
      pose();
      restart();
    },
    get rodLength() {
      return state.l;
    },
    set rodLength(v: number) {
      state.l = clamp(v, LIMITS.rodLength.min, LIMITS.rodLength.max);
      pose();
      restart();
    },
    get crankSpeed() {
      return state.omega;
    },
    set crankSpeed(v: number) {
      state.omega = clamp(v, LIMITS.crankSpeed.min, LIMITS.crankSpeed.max);
    },
    get angle() {
      return ((theta % TWO_PI) + TWO_PI) % TWO_PI;
    },
    get sliderDisplacement() {
      return sliderX;
    },
    get yokeDisplacement() {
      return yokeX;
    },
    get rodAngle() {
      return rod;
    },
    get strokes() {
      return strokes;
    },
    get curveRevision() {
      return revision;
    },
    sliderCurve,
    yokeCurve,
    step(dt) {
      const before = theta;
      theta += state.omega * dt;
      // A piston reverses at each dead centre, where the crank pin crosses the line of travel.
      strokes += Math.floor(theta / Math.PI) - Math.floor(before / Math.PI);
      pose();
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const w = turn;
      w.n++;
      w.c += c;
      w.s += s;
      w.cc += c * c;
      w.cs += c * s;
      w.ss += s * s;
      w.slider.y += sliderX;
      w.slider.yc += sliderX * c;
      w.slider.ys += sliderX * s;
      w.slider.yy += sliderX * sliderX;
      w.yoke.y += yokeX;
      w.yoke.yc += yokeX * c;
      w.yoke.ys += yokeX * s;
      w.yoke.yy += yokeX * yokeX;
      if (theta >= turnEnd) {
        done = analyse(w) ?? done;
        turn = emptyTurn();
        turnEnd = (Math.floor(theta / TWO_PI) + 1) * TWO_PI;
      }
      if (theta >= nextPoint) {
        const turns = theta / TWO_PI;
        sliderCurve.push(turns, sliderX);
        yokeCurve.push(turns, yokeX);
        nextPoint = theta + CURVE_STEP;
        revision++;
      }
    },
    reset() {
      state.r = DEFAULTS.crankRadius;
      state.l = DEFAULTS.rodLength;
      state.omega = DEFAULTS.crankSpeed;
      theta = phase0();
      strokes = 0;
      revision = 0;
      pose();
      restart();
      revision = 0;
    },
    get metrics(): Metrics {
      const a = analysis();
      const omega = state.omega;
      const sin = Math.sin(theta);
      const cos = Math.cos(theta);
      const root = Math.sqrt(state.l * state.l - (state.r * sin) ** 2);
      return {
        crankAngle: m.angle,
        crankSpeed: omega,
        crankRadius: state.r,
        rodLength: state.l,
        rodRatio: state.l / state.r,
        stroke: 2 * state.r,
        sliderDisplacement: sliderX,
        yokeDisplacement: yokeX,
        sliderVelocity: -state.r * omega * sin - (state.r * state.r * omega * sin * cos) / root,
        yokeVelocity: -state.r * omega * sin,
        rodAngle: rod,
        strokes,
        analysedSamples: a?.samples ?? 0,
        sliderDeviation: a?.slider ?? 0,
        yokeDeviation: a?.yoke ?? 0,
        plottedPoints: Math.min(sliderCurve.length, yokeCurve.length),
      };
    },
    get criterion() {
      const a = analysis();
      const plotted = Math.min(sliderCurve.length, yokeCurve.length);
      const met = a !== null && plotted > 0 && a.yoke < SINUSOID_TOLERANCE;
      return {
        met,
        detail: a === null ? "no analysed turn yet" : `yoke deviation ${a.yoke.toExponential(2)} of the crank radius (limit ${SINUSOID_TOLERANCE}), slider ${a.slider.toExponential(2)}, ${plotted} points plotted`,
      };
    },
  };
  return m;
}
