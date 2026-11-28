import type { Metrics } from "../../core/registry";
import type { ExhibitModel } from "../types";

/** A point in a mechanism's drawing plane, metres. */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/**
 * Peaucellier-Lipkin inversor. The fixed pivots O and Q are `CRANK` apart, the crank turns about Q and its end P therefore
 * draws a circle through O. Two arms of length `ARM` run from O to the rhombus corners A and B, and the rhombus (side `side`)
 * has P and R as its other corners. R is the inverse of P about O, so it moves on a straight line.
 */
export const CRANK = 0.22;
export const ARM = 0.42;

/** Watt's linkage: two rockers pivoted at O1 and O2 and a short coupler joining their free ends. */
export const ROCKER = 0.36;
export const COUPLER = 0.16;

export const DEFAULT_SIDE = 0.2;
export const DEFAULT_STROKE = 0.15;
export const DEFAULT_RATIO = 1;
export const DEFAULT_MOTOR = 1.2;
export const SIDE_RANGE = { min: 0.1, max: 0.3 } as const;
export const STROKE_RANGE = { min: 0.06, max: 0.25 } as const;
export const RATIO_RANGE = { min: 0.75, max: 1.25 } as const;
export const MOTOR_RANGE = { min: 0.5, max: 3 } as const;

/** Points per stroke in the analysis of each linkage. */
export const SAMPLES = 361;

export interface InversorPose {
  /** Crank angle about Q, zero when P is farthest from O. */
  theta: number;
  px: number;
  py: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  rx: number;
  ry: number;
}

export interface WattPose {
  /** Angle of the rocker pivoted at O1, zero when it lies along the line of the two pivots. */
  alpha: number;
  /** Free ends of the two rockers, and the tracing point on the coupler between them. */
  ax: number;
  ay: number;
  bx: number;
  by: number;
  px: number;
  py: number;
}

/** O of the inversor is the origin and Q is at (CRANK, 0). Returns null when the rhombus cannot close. */
export function solveInversor(side: number, theta: number): InversorPose | null {
  const px = CRANK * (1 + Math.cos(theta));
  const py = CRANK * Math.sin(theta);
  const r = Math.hypot(px, py);
  if (r < 1e-9) return null;
  // A and B are the intersections of the circle of radius ARM about O with the circle of radius `side` about P.
  const along = (ARM * ARM - side * side + r * r) / (2 * r);
  const h2 = ARM * ARM - along * along;
  if (h2 < 0) return null;
  const h = Math.sqrt(h2);
  const ux = px / r;
  const uy = py / r;
  const ax = along * ux - h * uy;
  const ay = along * uy + h * ux;
  const bx = along * ux + h * uy;
  const by = along * uy - h * ux;
  return { theta, px, py, ax, ay, bx, by, rx: ax + bx - px, ry: ay + by - py };
}

/** Pivot O1 is the origin; O2 is at (ROCKER + ROCKER * ratio, COUPLER). Returns null when the coupler cannot reach. */
export function solveWatt(ratio: number, alpha: number): WattPose | null {
  const r2 = ROCKER * ratio;
  const ax = ROCKER * Math.cos(alpha);
  const ay = ROCKER * Math.sin(alpha);
  const dx = ROCKER + r2 - ax;
  const dy = COUPLER - ay;
  const dist = Math.hypot(dx, dy);
  if (dist > COUPLER + r2 || dist < Math.abs(COUPLER - r2)) return null;
  // B is where the coupler's circle about A meets the second rocker's circle about O2, on the left of the line A to O2.
  const along = (COUPLER * COUPLER - r2 * r2 + dist * dist) / (2 * dist);
  const h2 = COUPLER * COUPLER - along * along;
  if (h2 < 0) return null;
  const h = Math.sqrt(h2);
  const bx = ax + (along * dx - h * dy) / dist;
  const by = ay + (along * dy + h * dx) / dist;
  // The tracing point divides the coupler in the inverse ratio of the rockers.
  const t = r2 / (ROCKER + r2);
  return { alpha, ax, ay, bx, by, px: ax + (bx - ax) * t, py: ay + (by - ay) * t };
}

/** How far a linkage's tracing point strays from the straight line through the ends of its stroke. */
export interface StrokeAnalysis {
  /** Distance between the two ends of the stroke. */
  travel: number;
  /** Largest distance of the traced path from the line joining the ends. */
  deviation: number;
  /** Sample positions along the stroke and sideways errors, both in percent of travel. */
  alongPercent: Float64Array;
  errorPercent: Float64Array;
  /** The traced points, and the line through the ends of the stroke (origin and unit direction). */
  x: Float64Array;
  y: Float64Array;
  originX: number;
  originY: number;
  directionX: number;
  directionY: number;
}

/** Traces the path from the drive angle `-amplitude` to `+amplitude` and measures its straightness. */
function analyse(point: (angle: number) => Vec2 | null, amplitude: number): StrokeAnalysis {
  const x = new Float64Array(SAMPLES);
  const y = new Float64Array(SAMPLES);
  for (let j = 0; j < SAMPLES; j++) {
    const p = point((-1 + (2 * j) / (SAMPLES - 1)) * amplitude);
    x[j] = p?.x ?? Number.NaN;
    y[j] = p?.y ?? Number.NaN;
  }
  const originX = x[0] as number;
  const originY = y[0] as number;
  const dx = (x[SAMPLES - 1] as number) - originX;
  const dy = (y[SAMPLES - 1] as number) - originY;
  const travel = Math.hypot(dx, dy);
  const directionX = dx / travel;
  const directionY = dy / travel;
  const alongPercent = new Float64Array(SAMPLES);
  const errorPercent = new Float64Array(SAMPLES);
  let deviation = 0;
  for (let j = 0; j < SAMPLES; j++) {
    const px = (x[j] as number) - originX;
    const py = (y[j] as number) - originY;
    const error = -px * directionY + py * directionX;
    alongPercent[j] = ((px * directionX + py * directionY) / travel) * 100;
    errorPercent[j] = (error / travel) * 100;
    deviation = Math.max(deviation, Math.abs(error));
  }
  return { travel, deviation, alongPercent, errorPercent, x, y, originX, originY, directionX, directionY };
}

/** The largest drive angle in [0, limit] at which a point stays within `reach` of where it is at rest, in both directions. */
function largestAmplitude(y: (angle: number) => number | null, limit: number, reach: number): number {
  const rest = y(0) as number;
  const ok = (angle: number): boolean => {
    const up = y(angle);
    const down = y(-angle);
    return up !== null && down !== null && Math.abs(up - rest) <= reach && Math.abs(down - rest) <= reach;
  };
  if (ok(limit)) return limit;
  let lo = 0;
  let hi = limit;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

export interface StraightLineModel extends ExhibitModel {
  readonly inversor: Readonly<InversorPose>;
  readonly watt: Readonly<WattPose>;
  /** Side of the Peaucellier rhombus, m. */
  readonly rhombusSide: number;
  /** Half the length of the stroke both linkages are driven through, m. */
  readonly strokeHalf: number;
  /** Length of the second Watt rocker relative to the first. */
  readonly rockerRatio: number;
  motorSpeed: number;
  setRhombusSide(value: number): void;
  setStrokeHalf(value: number): void;
  setRockerRatio(value: number): void;
  /** The measured straightness of each linkage over its whole stroke. */
  readonly inversorStroke: Readonly<StrokeAnalysis>;
  readonly wattStroke: Readonly<StrokeAnalysis>;
  /** Increases whenever a setting changes the geometry. */
  readonly revision: number;
  /** Quarters of a drive cycle completed: odd ones end a stroke, even ones cross its middle. */
  readonly quarters: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function createModel(): StraightLineModel {
  let side = DEFAULT_SIDE;
  let strokeHalf = DEFAULT_STROKE;
  let ratio = DEFAULT_RATIO;
  let phase = 0;
  let revision = 0;
  let inversorAmplitude = 0;
  let wattAmplitude = 0;
  let inversorPose = solveInversor(DEFAULT_SIDE, 0) as InversorPose;
  let wattPose = solveWatt(DEFAULT_RATIO, 0) as WattPose;
  let inversorStroke: StrokeAnalysis;
  let wattStroke: StrokeAnalysis;

  function refit(): void {
    revision++;
    inversorAmplitude = largestAmplitude((t) => solveInversor(side, t)?.ry ?? null, Math.PI, strokeHalf);
    wattAmplitude = largestAmplitude((a) => solveWatt(ratio, a)?.py ?? null, 1.4, strokeHalf);
    inversorStroke = analyse((t) => {
      const p = solveInversor(side, t);
      return p === null ? null : { x: p.rx, y: p.ry };
    }, inversorAmplitude);
    wattStroke = analyse((a) => {
      const p = solveWatt(ratio, a);
      return p === null ? null : { x: p.px, y: p.py };
    }, wattAmplitude);
    pose();
  }

  function pose(): void {
    const drive = Math.sin(phase);
    inversorPose = solveInversor(side, inversorAmplitude * drive) ?? inversorPose;
    wattPose = solveWatt(ratio, wattAmplitude * drive) ?? wattPose;
  }

  const offset = (s: StrokeAnalysis, x: number, y: number): number => -(x - s.originX) * s.directionY + (y - s.originY) * s.directionX;

  const model: StraightLineModel = {
    motorSpeed: DEFAULT_MOTOR,
    get inversor() {
      return inversorPose;
    },
    get watt() {
      return wattPose;
    },
    get rhombusSide() {
      return side;
    },
    get strokeHalf() {
      return strokeHalf;
    },
    get rockerRatio() {
      return ratio;
    },
    get inversorStroke() {
      return inversorStroke;
    },
    get wattStroke() {
      return wattStroke;
    },
    get revision() {
      return revision;
    },
    get quarters() {
      return Math.floor(phase / (Math.PI / 2));
    },
    setRhombusSide(value) {
      side = clamp(value, SIDE_RANGE.min, SIDE_RANGE.max);
      refit();
    },
    setStrokeHalf(value) {
      strokeHalf = clamp(value, STROKE_RANGE.min, STROKE_RANGE.max);
      refit();
    },
    setRockerRatio(value) {
      ratio = clamp(value, RATIO_RANGE.min, RATIO_RANGE.max);
      refit();
    },
    step(dt) {
      phase += model.motorSpeed * dt;
      pose();
    },
    reset() {
      side = DEFAULT_SIDE;
      strokeHalf = DEFAULT_STROKE;
      ratio = DEFAULT_RATIO;
      model.motorSpeed = DEFAULT_MOTOR;
      phase = 0;
      refit();
    },
    get metrics(): Metrics {
      const p = inversorStroke;
      const w = wattStroke;
      return {
        peaucellierTravel: p.travel,
        peaucellierDeviation: p.deviation,
        peaucellierDeviationRatio: p.deviation / p.travel,
        wattTravel: w.travel,
        wattDeviation: w.deviation,
        wattDeviationRatio: w.deviation / w.travel,
        peaucellierX: inversorPose.rx,
        peaucellierY: inversorPose.ry,
        peaucellierOffset: offset(p, inversorPose.rx, inversorPose.ry),
        wattX: wattPose.px,
        wattY: wattPose.py,
        wattOffset: offset(w, wattPose.px, wattPose.py),
        driveAngle: inversorPose.theta,
        rockerAngle: wattPose.alpha,
        rhombusSide: side,
        strokeHalf,
        rockerRatio: ratio,
        motorSpeed: model.motorSpeed,
        quarters: model.quarters,
      };
    },
    get criterion() {
      const p = inversorStroke.deviation / inversorStroke.travel;
      const w = wattStroke.deviation / wattStroke.travel;
      return {
        met: p < 0.001 && inversorStroke.travel > 0 && wattStroke.travel > 0 && Number.isFinite(w),
        detail: `Peaucellier-Lipkin deviation ${(p * 100).toExponential(2)}% of ${inversorStroke.travel.toFixed(3)} m; Watt ${(w * 100).toFixed(3)}% of ${wattStroke.travel.toFixed(3)} m`,
      };
    },
  };
  refit();
  return model;
}
