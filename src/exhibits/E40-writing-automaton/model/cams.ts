/**
 * Cam synthesis for the writing automaton (E40). A word becomes three cams on one shaft: an x cam and a y cam
 * that move the pen over the paper through levers, and a lift cam that lowers and raises it. One turn of the shaft
 * writes the whole word and returns the pen home. Pure model: no rendering, no randomness.
 *
 * Each cam is a table of follower displacements (metres at the cam) sampled at equal shaft angles. The pen's paper
 * position is the displacement times the lever `ratio`. Between table entries the profile is a periodic
 * Catmull-Rom spline, so a follower rides a smooth profile.
 */

import type { Point } from "./font";
import {
  HOME,
  IDLE_PERIOD,
  LIFT_TIME,
  MIN_TRAVEL_TIME,
  PEN_LIFT,
  TRAVEL_SPEED,
  WRITE_SPEED,
  cleanWord,
  targetStrokes,
} from "./paper";

/** Samples per cam turn. At the writing speed this is a pen step well below 0.2 mm per sample. */
export const CAM_SAMPLES = 8192;

export type CamName = "x" | "y" | "lift";

export interface Cam {
  name: CamName;
  /** Radius of the cam's base circle (m). The profile radius at an angle is `base + follower displacement`. */
  base: number;
  /** Lever ratio from follower displacement to pen displacement. */
  ratio: number;
  /** Follower displacement (m, at the cam) at shaft angle 2π·i/CAM_SAMPLES. */
  lift: Float64Array;
}

export interface CamSet {
  /** The cleaned word these cams write. */
  word: string;
  /** Seconds the shaft takes for one turn, so that the pen moves at WRITE_SPEED while writing. */
  period: number;
  x: Cam;
  y: Cam;
  lift: Cam;
}

export interface PenPosition {
  /** Paper coordinates (m). */
  x: number;
  y: number;
  /** Height of the pen above the paper (m); the pen inks while this is below CONTACT_HEIGHT. */
  z: number;
}

const CAM_RATIOS: Record<CamName, number> = { x: 10, y: 5, lift: 2 };
const CAM_BASE = 0.03;

/** Position along a path from 0 to 1 over u in [0, 1]: constant speed with smooth acceleration ramps at both ends. */
function ramped(u: number, ramp: number): number {
  const peak = 1 / (1 - ramp);
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < ramp) return (peak * u * u) / (2 * ramp);
  if (u > 1 - ramp) return 1 - (peak * (1 - u) * (1 - u)) / (2 * ramp);
  return peak * (ramp / 2 + (u - ramp));
}

function smoothstep(u: number): number {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
}

interface Phase {
  duration: number;
  at(u: number): PenPosition;
}

function polylineLength(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot((points[i] as Point).x - (points[i - 1] as Point).x, (points[i] as Point).y - (points[i - 1] as Point).y);
  }
  return total;
}

function pointAlong(points: readonly Point[], total: number, fraction: number): Point {
  let remaining = fraction * total;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (remaining <= len || i === points.length - 1) {
      const t = len === 0 ? 0 : Math.min(1, remaining / len);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    remaining -= len;
  }
  return points[0] as Point;
}

function travelPhase(from: Point, to: Point): Phase {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  return {
    duration: Math.max(MIN_TRAVEL_TIME, distance / TRAVEL_SPEED),
    at: (u) => {
      const s = ramped(u, 0.5);
      return { x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s, z: PEN_LIFT };
    },
  };
}

function lowerPhase(at: Point): Phase {
  return { duration: LIFT_TIME, at: (u) => ({ x: at.x, y: at.y, z: PEN_LIFT * (1 - smoothstep(u)) }) };
}

function raisePhase(at: Point): Phase {
  return { duration: LIFT_TIME, at: (u) => ({ x: at.x, y: at.y, z: PEN_LIFT * smoothstep(u) }) };
}

function writePhase(points: readonly Point[]): Phase {
  const total = polylineLength(points);
  return {
    duration: total / WRITE_SPEED,
    at: (u) => {
      const p = pointAlong(points, total, ramped(u, 0.12));
      return { x: p.x, y: p.y, z: 0 };
    },
  };
}

function buildPhases(word: string): Phase[] {
  const strokes = targetStrokes(word);
  if (strokes.length === 0) return [{ duration: IDLE_PERIOD, at: () => ({ x: HOME.x, y: HOME.y, z: PEN_LIFT }) }];
  const phases: Phase[] = [];
  let at: Point = HOME;
  for (const stroke of strokes) {
    const first = stroke[0] as Point;
    const last = stroke[stroke.length - 1] as Point;
    phases.push(travelPhase(at, first), lowerPhase(first), writePhase(stroke), raisePhase(last));
    at = last;
  }
  phases.push(travelPhase(at, HOME));
  return phases;
}

function makeCam(name: CamName, pen: (position: PenPosition) => number, samples: PenPosition[]): Cam {
  const ratio = CAM_RATIOS[name];
  const lift = new Float64Array(CAM_SAMPLES);
  for (let i = 0; i < CAM_SAMPLES; i++) lift[i] = pen(samples[i] as PenPosition) / ratio;
  return { name, base: CAM_BASE, ratio, lift };
}

/** Generates the three cams that write `word` (A–Z, at most 8 letters; use `cleanWord` on typed text). */
export function synthesizeCams(word: string): CamSet {
  const clean = cleanWord(word);
  if (clean !== word) throw new Error(`synthesizeCams needs a cleaned word (A-Z, at most 8 letters); got "${word}"`);
  const phases = buildPhases(clean);
  const period = phases.reduce((sum, p) => sum + p.duration, 0);
  const samples: PenPosition[] = [];
  let index = 0;
  let phaseStart = 0;
  for (let i = 0; i < CAM_SAMPLES; i++) {
    const t = (i / CAM_SAMPLES) * period;
    while (index < phases.length - 1 && t >= phaseStart + (phases[index] as Phase).duration) {
      phaseStart += (phases[index] as Phase).duration;
      index++;
    }
    const phase = phases[index] as Phase;
    samples.push(phase.at((t - phaseStart) / phase.duration));
  }
  return {
    word: clean,
    period,
    x: makeCam("x", (p) => p.x, samples),
    y: makeCam("y", (p) => p.y, samples),
    lift: makeCam("lift", (p) => p.z, samples),
  };
}

/** Follower displacement (m at the cam) at shaft angle `angle` (rad, any value; the profile repeats every 2π). */
export function followerDisplacement(cam: Cam, angle: number): number {
  const n = cam.lift.length;
  const turns = angle / (2 * Math.PI);
  const position = (turns - Math.floor(turns)) * n;
  const i = Math.floor(position);
  const f = position - i;
  const p0 = cam.lift[(i + n - 1) % n] as number;
  const p1 = cam.lift[i % n] as number;
  const p2 = cam.lift[(i + 1) % n] as number;
  const p3 = cam.lift[(i + 2) % n] as number;
  return (
    0.5 *
    (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f)
  );
}

/** Radius of the cam's outline at `angle`: base circle plus the follower displacement (m). */
export function camRadius(cam: Cam, angle: number): number {
  return cam.base + followerDisplacement(cam, angle);
}

/** Where the pen is when the shaft is at `angle`. */
export function penAt(set: CamSet, angle: number): PenPosition {
  return {
    x: followerDisplacement(set.x, angle) * set.x.ratio,
    y: followerDisplacement(set.y, angle) * set.y.ratio,
    z: followerDisplacement(set.lift, angle) * set.lift.ratio,
  };
}
