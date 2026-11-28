import type { Metrics } from "../../core/registry";
import type { Criterion, ExhibitModel } from "../types";

/**
 * A Wankel rotary engine, built from its own kinematics. The eccentric shaft turns at the controlled speed. A 20-tooth gear
 * fixed to the housing meshes with a 30-tooth internal gear in the rotor, so the rotor turns at 1 - 20/30 = one third of the
 * shaft's speed (the Willis relation for a planet carried on the shaft). The rotor centre rides the eccentric at radius e and the
 * apexes sit a distance R from it, 120 degrees apart. The housing is the epitrochoid drawn by a point R from the centre of a
 * circle that rolls around the shaft: it is built from R and e alone, never from the rotor's motion. The model then measures
 * how far each apex is from that wall. Chamber volumes come from the area between the wall and the rotor flank.
 */

const TAU = 2 * Math.PI;
const THIRD = TAU / 3;

/** Distance from the rotor centre to an apex, in metres. */
export const APEX_RADIUS = 0.5;
/** Width of the rotor and the housing, in metres. */
export const ROTOR_WIDTH = 0.28;
/** Teeth of the fixed gear on the housing and of the internal gear in the rotor. */
export const SUN_TEETH = 20;
export const RING_TEETH = 30;
/** The rotor turns this fraction of a shaft turn per shaft turn. */
export const ROTOR_RATIO = 1 - SUN_TEETH / RING_TEETH;
/** The shaft speed range and default, in rad/s. */
export const SPEED_MIN = 2;
export const SPEED_MAX = 40;
export const SPEED_DEFAULT = 12;
/** The apex radius over the eccentricity: 6 in a typical engine. */
export const K_MIN = 5;
export const K_MAX = 8;
export const K_DEFAULT = 6;
/** The criterion: every apex stays within this fraction of the rotor radius from the wall. */
export const WALL_TOLERANCE = 0.005;
/** Strokes, in firing order. */
export const STROKES = ["intake", "compression", "power", "exhaust"] as const;

const WALL_POINTS = 240;
const ARC_POINTS = 24;
/** Shaft angle at which chamber 0 is smallest: the start of its intake stroke. */
const INTAKE_START = Math.PI / 2;
/** One four-stroke cycle takes three shaft turns, each stroke a quarter of it. */
const STROKE_SPAN = 1.5 * Math.PI;
const CYCLE = 6 * Math.PI;

/** The point of the housing wall at parameter `a`: an epitrochoid whose generating point is `radius` from the rolling centre. */
export function wallPoint(a: number, radius: number, ecc: number): { x: number; y: number } {
  return { x: ecc * Math.cos(3 * a) + radius * Math.cos(a), y: ecc * Math.sin(3 * a) + radius * Math.sin(a) };
}

export interface WankelModel extends ExhibitModel {
  /** Shaft speed in rad/s. */
  shaftSpeed: number;
  /** Apex radius over eccentricity. Changing it reshapes the housing. */
  radiusRatio: number;
  readonly eccentricity: number;
  /** Unwrapped angles, in radians. */
  readonly shaftAngle: number;
  readonly rotorAngle: number;
  readonly sparkCount: number;
  /** Stroke index (0 intake, 1 compression, 2 power, 3 exhaust) of each chamber. */
  strokeOf(chamber: number): number;
  /** Chamber volume in m^3 for each of the three rotor faces. */
  chamberVolume(chamber: number): number;
  /** The housing wall, closed, as x/y pairs. */
  wallLoop(count: number): number[];
  /** The housing wall from apex `chamber` to the next apex, as x/y pairs. */
  chamberArc(chamber: number, count: number): number[];
}

export function createModel(): WankelModel {
  let radiusRatio = K_DEFAULT;
  let ecc = APEX_RADIUS / radiusRatio;
  let wall = new Float64Array(2 * WALL_POINTS);
  let shaftSpeed = SPEED_DEFAULT;
  let shaft = 0;
  let rotor = 0;
  let sparks = 0;
  let maxDeviation = 0;
  const deviation = [0, 0, 0];
  const strokes = [0, 0, 0];
  const apex = new Float64Array(2);

  function buildWall(): void {
    wall = new Float64Array(2 * WALL_POINTS);
    for (let i = 0; i < WALL_POINTS; i++) {
      const p = wallPoint((i / WALL_POINTS) * TAU, APEX_RADIUS, ecc);
      wall[2 * i] = p.x;
      wall[2 * i + 1] = p.y;
    }
  }

  function segmentDistance(px: number, py: number, i: number, j: number): number {
    const ax = wall[2 * i] as number;
    const ay = wall[2 * i + 1] as number;
    const bx = (wall[2 * j] as number) - ax;
    const by = (wall[2 * j + 1] as number) - ay;
    const len2 = bx * bx + by * by;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * bx + (py - ay) * by) / len2));
    return Math.hypot(px - ax - t * bx, py - ay - t * by);
  }

  /** Distance from a point to the closest part of the housing wall. */
  function wallDistance(px: number, py: number): number {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < WALL_POINTS; i++) {
      const dx = (wall[2 * i] as number) - px;
      const dy = (wall[2 * i + 1] as number) - py;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const before = (best + WALL_POINTS - 1) % WALL_POINTS;
    const after = (best + 1) % WALL_POINTS;
    return Math.min(segmentDistance(px, py, before, best), segmentDistance(px, py, best, after));
  }

  /** Where apex `k` is: the rotor centre on the eccentric plus the apex's own vector from the rotor's angle. */
  function placeApex(k: number): void {
    const a = rotor + k * THIRD;
    apex[0] = ecc * Math.cos(shaft) + APEX_RADIUS * Math.cos(a);
    apex[1] = ecc * Math.sin(shaft) + APEX_RADIUS * Math.sin(a);
  }

  function strokeIndex(k: number): number {
    const phase = (((shaft + k * TAU - INTAKE_START) % CYCLE) + CYCLE) % CYCLE;
    return Math.min(3, Math.floor(phase / STROKE_SPAN));
  }

  function measure(): void {
    for (let k = 0; k < 3; k++) {
      placeApex(k);
      const d = wallDistance(apex[0] as number, apex[1] as number);
      deviation[k] = d;
      if (d > maxDeviation) maxDeviation = d;
    }
  }

  function track(): void {
    for (let k = 0; k < 3; k++) {
      const s = strokeIndex(k);
      if (s === 2 && strokes[k] === 1) sparks++;
      strokes[k] = s;
    }
  }

  function arc(chamber: number, count: number): number[] {
    const out: number[] = [];
    const a0 = rotor + chamber * THIRD;
    for (let j = 0; j <= count; j++) {
      const p = wallPoint(a0 + (j / count) * THIRD, APEX_RADIUS, ecc);
      out.push(p.x, p.y);
    }
    return out;
  }

  function turns(): { shaft: number; rotor: number } {
    return { shaft: shaft / TAU, rotor: rotor / TAU };
  }

  function start(): void {
    radiusRatio = K_DEFAULT;
    ecc = APEX_RADIUS / radiusRatio;
    buildWall();
    shaftSpeed = SPEED_DEFAULT;
    shaft = 0;
    rotor = 0;
    sparks = 0;
    maxDeviation = 0;
    for (let k = 0; k < 3; k++) strokes[k] = strokeIndex(k);
    measure();
  }
  start();

  const model: WankelModel = {
    get shaftSpeed() {
      return shaftSpeed;
    },
    set shaftSpeed(v: number) {
      shaftSpeed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, v));
    },
    get radiusRatio() {
      return radiusRatio;
    },
    set radiusRatio(v: number) {
      radiusRatio = Math.min(K_MAX, Math.max(K_MIN, v));
      ecc = APEX_RADIUS / radiusRatio;
      buildWall();
      maxDeviation = 0;
      measure();
    },
    get eccentricity() {
      return ecc;
    },
    get shaftAngle() {
      return shaft;
    },
    get rotorAngle() {
      return rotor;
    },
    get sparkCount() {
      return sparks;
    },
    strokeOf: (chamber) => strokes[chamber] ?? 0,
    chamberVolume(chamber) {
      const pts = arc(chamber, ARC_POINTS);
      let twiceArea = 0;
      let px = pts[pts.length - 2] as number;
      let py = pts[pts.length - 1] as number;
      for (let i = 0; i < pts.length; i += 2) {
        const x = pts[i] as number;
        const y = pts[i + 1] as number;
        twiceArea += px * y - x * py;
        px = x;
        py = y;
      }
      return (Math.abs(twiceArea) / 2) * ROTOR_WIDTH;
    },
    wallLoop(count) {
      const out: number[] = [];
      for (let i = 0; i < count; i++) {
        const p = wallPoint((i / count) * TAU, APEX_RADIUS, ecc);
        out.push(p.x, p.y);
      }
      return out;
    },
    chamberArc: arc,
    step(dt) {
      const dTheta = shaftSpeed * dt;
      shaft += dTheta;
      rotor += ROTOR_RATIO * dTheta;
      track();
      measure();
    },
    reset: start,
    get metrics(): Metrics {
      const t = turns();
      return {
        shaftSpeed,
        rotorSpeed: ROTOR_RATIO * shaftSpeed,
        shaftAngle: ((shaft % TAU) + TAU) % TAU,
        rotorAngle: ((rotor % TAU) + TAU) % TAU,
        shaftTurns: t.shaft,
        rotorTurns: t.rotor,
        rotorToShaftRatio: t.shaft === 0 ? ROTOR_RATIO : t.rotor / t.shaft,
        apexRadius: APEX_RADIUS,
        eccentricity: ecc,
        apexDeviations: [deviation[0] as number, deviation[1] as number, deviation[2] as number],
        apexDeviation: Math.max(...deviation),
        apexDeviationMax: maxDeviation,
        apexDeviationFraction: Math.max(...deviation) / APEX_RADIUS,
        apexDeviationMaxFraction: maxDeviation / APEX_RADIUS,
        chamberVolumes: [model.chamberVolume(0), model.chamberVolume(1), model.chamberVolume(2)],
        strokes: [strokes[0] as number, strokes[1] as number, strokes[2] as number],
        sparkCount: sparks,
      };
    },
    get criterion(): Criterion {
      const t = turns();
      const ratio = t.shaft === 0 ? ROTOR_RATIO : t.rotor / t.shaft;
      const frac = maxDeviation / APEX_RADIUS;
      return {
        met: frac <= WALL_TOLERANCE && Math.abs(ratio - 1 / 3) < 1e-6,
        detail: `rotor/shaft ${ratio.toFixed(6)} vs 0.333333, apex off the wall by at most ${(frac * 100).toExponential(2)} % of R (limit 0.5 %)`,
      };
    },
  };
  return model;
}
