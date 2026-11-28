import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

/** Theo Jansen's "holy numbers", the proportions of his leg in his own units (crank radius m = 15). */
export const HOLY = { a: 38.0, b: 41.5, c: 39.3, d: 40.1, e: 55.8, f: 39.4, g: 36.7, h: 65.7, i: 49.0, j: 50.0, k: 61.9, l: 7.8, m: 15.0 } as const;

/** Metres per Jansen unit. */
export const SCALE = 0.009;
const S = SCALE;

/** The joints of one leg, indexed into `Walker.joints`: the crank pin, then the five joints of the linkage; the last is the foot. */
export const JOINT = { crank: 0, p1: 1, p2: 2, p3: 3, p4: 4, foot: 5 } as const;
export const JOINTS_PER_LEG = 6;

export const LEG_COUNT = 12;
/** The fixed pivot of every leg, relative to the crankshaft axis, in the plane of the leg (x along the track, y up). */
export const PIVOT = { x: -HOLY.a * S, y: -HOLY.l * S } as const;
export const CRANK_RADIUS = HOLY.m * S;

/** A stance foot is one within this height of the lowest point of the foot path, in metres. */
export const CONTACT_BAND = 2 * S;
/** The criterion: no stance foot slips by this fraction of the body speed or more. */
export const SLIP_LIMIT = 0.02;
/** The body turns round when its centre reaches this distance from the middle of the track, in metres. */
export const TRACK_HALF = 2.6;

export const GAITS = ["alternating", "wave"] as const;
export type Gait = (typeof GAITS)[number];

export const CRANK_SPEED_DEFAULT = 1.5;
export const CRANK_SPEED_MIN = 0.5;
export const CRANK_SPEED_MAX = 4;

const TAU = 2 * Math.PI;
const LEG_PHASE_STEP = TAU / LEG_COUNT;

/** Link lengths in metres. */
const LB = HOLY.b * S;
const LC = HOLY.c * S;
const LD = HOLY.d * S;
const LE = HOLY.e * S;
const LF = HOLY.f * S;
const LG = HOLY.g * S;
const LH = HOLY.h * S;
const LI = HOLY.i * S;
const LJ = HOLY.j * S;
const LK = HOLY.k * S;

/**
 * Solves the leg for crank angle `theta` (radians, in the plane of the leg) and writes the six joints, in metres, to
 * `out` from `at`: x, y for each of the joints in `JOINT` order. Every joint is the intersection of two circles, so
 * the leg's motion comes from its link lengths alone. Returns false if the links cannot close.
 */
export function solveLeg(theta: number, out: Float64Array, at: number): boolean {
  const mx = CRANK_RADIUS * Math.cos(theta);
  const my = CRANK_RADIUS * Math.sin(theta);
  // P1: LB from the fixed pivot and LK from the crank pin. P2: LC from the pivot and LJ from the crank pin.
  if (!circles(PIVOT.x, PIVOT.y, LB, mx, my, LK, -1, out, at + 2)) return false;
  if (!circles(PIVOT.x, PIVOT.y, LC, mx, my, LJ, 1, out, at + 4)) return false;
  // P3 hangs from P1 (LD) and P2 (LE); P4 from P1 (LG) and P3 (LI); the foot from P1 (LH) and P4 (LF).
  const x1 = out[at + 2] as number;
  const y1 = out[at + 3] as number;
  if (!circles(x1, y1, LD, out[at + 4] as number, out[at + 5] as number, LE, -1, out, at + 6)) return false;
  if (!circles(x1, y1, LG, out[at + 6] as number, out[at + 7] as number, LI, -1, out, at + 8)) return false;
  if (!circles(x1, y1, LH, out[at + 8] as number, out[at + 9] as number, LF, -1, out, at + 10)) return false;
  out[at] = mx;
  out[at + 1] = my;
  return true;
}

/** The point at distance `r1` from (x1, y1) and `r2` from (x2, y2), on the side `side` (+1 or -1) of the line joining them. */
function circles(x1: number, y1: number, r1: number, x2: number, y2: number, r2: number, side: number, out: Float64Array, at: number): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const d2 = dx * dx + dy * dy;
  const d = Math.sqrt(d2);
  const along = (d2 + r1 * r1 - r2 * r2) / (2 * d);
  const h2 = r1 * r1 - along * along;
  if (!(h2 >= 0)) return false;
  const h = side * Math.sqrt(h2);
  out[at] = x1 + (along * dx - h * dy) / d;
  out[at + 1] = y1 + (along * dy + h * dx) / d;
  return true;
}

/** The foot's height at the lowest point of its path, in the plane of the leg, in metres (negative: below the crankshaft). */
export const GROUND = ((): number => {
  const joints = new Float64Array(JOINTS_PER_LEG * 2);
  let lowest = Infinity;
  for (let n = 0; n < 720; n++) {
    solveLeg((TAU * n) / 720, joints, 0);
    lowest = Math.min(lowest, joints[JOINT.foot * 2 + 1] as number);
  }
  return lowest;
})();

export interface WalkerModel extends ExhibitModel {
  /** Crankshaft speed, rad/s. */
  crankSpeed: number;
  gait: Gait;
  /** Joints of every leg in the plane of the leg, metres: `LEG_COUNT` blocks of `JOINTS_PER_LEG` (x, y) pairs. */
  readonly joints: Float64Array;
  /** Which legs are in stance now. */
  readonly stance: Uint8Array;
  /** The crank angle of each leg, radians. */
  readonly legAngles: Float64Array;
  /** Position of the body along the track, metres. */
  readonly position: number;
  /** +1 walking towards +z, -1 the other way. */
  readonly direction: number;
  /** Shaft angle, radians. */
  readonly shaftAngle: number;
  /** Count of feet that have come down, for footfall sounds. */
  readonly footfalls: number;
  turnAround(): void;
}

export function createModel(_rng: RngStream): WalkerModel {
  const joints = new Float64Array(LEG_COUNT * JOINTS_PER_LEG * 2);
  const previousFootX = new Float64Array(LEG_COUNT);
  const footSpeed = new Float64Array(LEG_COUNT);
  const stance = new Uint8Array(LEG_COUNT);
  const legAngles = new Float64Array(LEG_COUNT);
  let crankSpeed = CRANK_SPEED_DEFAULT;
  let gait: Gait = "alternating";
  let shaft = 0;
  let direction = 1;
  let position = -TRACK_HALF;
  let bodySpeed = 0;
  let stanceFeet = 0;
  let slip = 0;
  let peakSlip = 0;
  let footfalls = 0;
  let distance = 0;
  let steps = 0;

  const legPhase = (leg: number): number => (gait === "wave" ? leg * LEG_PHASE_STEP : (leg * 5 * LEG_PHASE_STEP) % TAU);

  /** Puts every leg at the shaft angle, and marks which feet are in stance. */
  function pose(): void {
    for (let leg = 0; leg < LEG_COUNT; leg++) {
      const angle = legPhase(leg) + shaft;
      legAngles[leg] = angle;
      solveLeg(angle, joints, leg * JOINTS_PER_LEG * 2);
    }
  }

  function settle(): void {
    pose();
    stanceFeet = 0;
    for (let leg = 0; leg < LEG_COUNT; leg++) {
      const foot = (leg * JOINTS_PER_LEG + JOINT.foot) * 2;
      previousFootX[leg] = joints[foot] as number;
      const down = (joints[foot + 1] as number) - GROUND <= CONTACT_BAND;
      stance[leg] = down ? 1 : 0;
      if (down) stanceFeet++;
    }
  }

  const model: WalkerModel = {
    get crankSpeed() {
      return crankSpeed;
    },
    set crankSpeed(v) {
      crankSpeed = Math.min(CRANK_SPEED_MAX, Math.max(CRANK_SPEED_MIN, v));
    },
    get gait() {
      return gait;
    },
    set gait(v) {
      gait = v === "wave" ? "wave" : "alternating";
      settle();
    },
    joints,
    stance,
    legAngles,
    get position() {
      return position;
    },
    get direction() {
      return direction;
    },
    get shaftAngle() {
      return shaft;
    },
    get footfalls() {
      return footfalls;
    },
    turnAround() {
      direction = -direction;
    },
    step(dt) {
      steps++;
      // The foot path is traced as the crank angle falls when the body walks towards +z, so the shaft turns the other way.
      shaft = (shaft - direction * crankSpeed * dt) % TAU;
      pose();
      let sum = 0;
      let down = 0;
      for (let leg = 0; leg < LEG_COUNT; leg++) {
        const foot = (leg * JOINTS_PER_LEG + JOINT.foot) * 2;
        const x = joints[foot] as number;
        const u = (x - (previousFootX[leg] as number)) / dt;
        previousFootX[leg] = x;
        footSpeed[leg] = u;
        const isDown = (joints[foot + 1] as number) - GROUND <= CONTACT_BAND;
        if (isDown) {
          sum -= u;
          down++;
          if (stance[leg] === 0) footfalls++;
        }
        stance[leg] = isDown ? 1 : 0;
      }
      stanceFeet = down;
      if (down === 0) return;
      // The body moves so that the stance feet stand still on the ground: its velocity is the mean backward foot speed.
      const v = sum / down;
      bodySpeed = Math.abs(v);
      slip = 0;
      for (let leg = 0; leg < LEG_COUNT; leg++) {
        if (stance[leg] === 1) slip = Math.max(slip, Math.abs(v + (footSpeed[leg] as number)) / Math.max(bodySpeed, 1e-9));
      }
      peakSlip = Math.max(peakSlip, slip);
      position += v * dt;
      distance += Math.abs(v) * dt;
      if (position >= TRACK_HALF && direction > 0) direction = -1;
      else if (position <= -TRACK_HALF && direction < 0) direction = 1;
    },
    reset() {
      crankSpeed = CRANK_SPEED_DEFAULT;
      gait = "alternating";
      shaft = 0;
      direction = 1;
      position = -TRACK_HALF;
      bodySpeed = 0;
      slip = 0;
      peakSlip = 0;
      footfalls = 0;
      distance = 0;
      steps = 0;
      settle();
    },
    get metrics(): Metrics {
      return {
        legCount: LEG_COUNT,
        crankSpeed,
        gait,
        bodyPosition: position,
        bodySpeed,
        distance,
        stanceFeet,
        stanceSlip: slip,
        stanceSlipPercent: slip * 100,
        peakStanceSlip: peakSlip,
        slipLimit: SLIP_LIMIT,
        footfalls,
      };
    },
    get criterion() {
      const met = steps > 0 ? peakSlip < SLIP_LIMIT && stanceFeet >= 1 && distance > 0 : true;
      return { met, detail: `peak stance slip ${(peakSlip * 100).toFixed(2)}% of body speed with ${stanceFeet} feet down, limit ${SLIP_LIMIT * 100}%` };
    },
  };
  settle();
  return model;
}
