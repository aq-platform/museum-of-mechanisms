import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

/**
 * A two-cylinder locomotive with Walschaerts valve gear, built from its own kinematics and a steam cycle.
 *
 * Each side has a crank on the driving wheel, a main rod to the crosshead and a piston. The valve gear takes two
 * motions: the return crank, a quarter turn behind the main crank, swings the expansion link, and the radius rod's block
 * rides in that link; the combination lever adds the crosshead's own motion for lap and lead. The valve therefore moves
 *
 *     nu = LAP_AND_LEAD * (crosshead offset / crank radius) + lever * LINK_THROW * sin(crank angle)
 *
 * and nothing else: the reverser lever sets how far the block sits from the link's pivot, which sets the cut-off, and
 * on which side of the pivot, which sets the direction. Steam enters an end of the cylinder while the valve is open to it
 * (nu beyond the lap), expands once the valve has closed, escapes when the valve passes mid-travel and is compressed
 * after the exhaust closes. The torque on the wheels is the piston force times the exact slider-crank lever arm
 * (virtual work), so the locomotive runs whichever way the valve gear admits steam for, and nothing is read from a table.
 * The second cylinder's crank is a quarter turn from the first, so the engine starts from any position.
 */

const TAU = 2 * Math.PI;

/** Driving wheel radius, crank radius and main rod length, m. */
export const WHEEL_RADIUS = 0.45;
export const CRANK = 0.17;
export const ROD = 1.5;
/** Piston area, m² (bore 0.16 m), and the clearance at each cylinder end, m of stroke length. */
const AREA = 0.0201;
const CLEARANCE = 0.02;
/** Valve lap, lead and the travel the link adds in full gear, m. */
export const LAP = 0.025;
const LEAD = 0.003;
export const LAP_AND_LEAD = LAP + LEAD;
export const LINK_THROW = 0.064;
/** Boiler pressure at the regulator, and back pressure in the blast pipe, Pa gauge. */
const BOILER = 1.0e6;
const BLAST = 2.0e4;
/** Locomotive inertia at the wheels, kg m²; rolling drag is `DRAG` N m per rad/s plus `STATIC_DRAG` N m. */
const INERTIA = 1200;
const DRAG = 640;
const STATIC_DRAG = 100;
/** How fast the reverser screw turns the lever, 1/s. */
const LEVER_RATE = 1.2;
/** Slower than this the locomotive counts as standing. */
const MOVING = 0.2;
const Q_MIN = ROD - CRANK;
const Q_MAX = ROD + CRANK;

export const CUTOFF_MIN = 0.15;
export const CUTOFF_MAX = 0.75;
export const REGULATOR_MIN = 0.4;
export const DEFAULTS = { cutoff: 0.45, regulator: 1, reverse: false } as const;
/** The locomotive starts already running at about this speed, rad/s. */
const START_SPEED = 4.3;

/** The lever position (-1 to 1; 1 is full forward gear) that makes the valve close at `cutoff` of the stroke. */
export function leverFor(cutoff: number): number {
  const q = Q_MAX - 2 * CRANK * cutoff;
  const cos = (q * q - ROD * ROD + CRANK * CRANK) / (2 * q * CRANK);
  const sin = Math.sqrt(Math.max(1e-9, 1 - cos * cos));
  return Math.min(1, Math.max(0, (LAP - (LAP_AND_LEAD * (q - ROD)) / CRANK) / (LINK_THROW * sin)));
}

/** One side of the locomotive: where its crank, crosshead and valve are. */
export interface SideState {
  /** The crank angle, rad; the wheel turns forward as it grows. */
  crank: number;
  /** Crosshead distance from the mid-stroke position, m (positive is toward the cylinder). */
  crosshead: number;
  /** Valve displacement from the gear, m (positive admits steam to the cylinder's front end). */
  valve: number;
  /** Steam pressure in the front and back end of the cylinder, Pa gauge. */
  front: number;
  back: number;
}

export interface ValveGearModel extends ExhibitModel {
  /** Reverser direction: true to run in reverse. */
  reverse: boolean;
  /** Commanded cut-off, as a fraction of the piston stroke. */
  cutoff: number;
  /** Regulator opening, a fraction of boiler pressure. */
  regulator: number;
  /** Lever position, -1 (full reverse gear) to 1 (full forward gear); it follows the commanded value at `LEVER_RATE`. */
  readonly lever: number;
  readonly wheelAngle: number;
  readonly travel: number;
  readonly wheelSpeed: number;
  /** Count of exhaust beats so far; the view sounds a chuff on each. */
  readonly exhaustBeats: number;
  /** The right side (+x of the locomotive) is `sides[0]`, the left side `sides[1]`, a quarter turn behind it. */
  readonly sides: readonly [SideState, SideState];
}

interface Side extends SideState {
  admitFront: boolean;
  admitBack: boolean;
  exhaustFront: boolean;
  exhaustBack: boolean;
  /** P times the end's length: constant while the end is shut (isothermal steam). */
  chargeFront: number;
  chargeBack: number;
}

const sideOf = (): Side => ({
  crank: 0,
  crosshead: 0,
  valve: 0,
  front: 0,
  back: 0,
  admitFront: false,
  admitBack: false,
  exhaustFront: false,
  exhaustBack: false,
  chargeFront: 0,
  chargeBack: 0,
});

export function createModel(rng: RngStream): ValveGearModel {
  let reverse: boolean = DEFAULTS.reverse;
  let cutoff: number = DEFAULTS.cutoff;
  let regulator: number = DEFAULTS.regulator;
  let lever = 0;
  let omega = 0;
  let theta = 0;
  let travel = 0;
  let turns = 0;
  let beats = 0;
  let torque = 0;
  let measuredCutoff: number = DEFAULTS.cutoff;
  const sides: [Side, Side] = [sideOf(), sideOf()];

  const target = (): number => (reverse ? -1 : 1) * leverFor(cutoff);

  /** Brings one side to crank angle `angle`, and returns its torque on the wheels, N m. */
  const evaluate = (s: Side, angle: number, boiler: number): number => {
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const root = Math.sqrt(ROD * ROD - CRANK * CRANK * sin * sin);
    const q = CRANK * cos + root;
    s.crank = angle;
    s.crosshead = q - ROD;
    s.valve = (LAP_AND_LEAD * (q - ROD)) / CRANK + lever * LINK_THROW * sin;
    const lengthFront = Q_MAX + CLEARANCE - q;
    const lengthBack = q - Q_MIN + CLEARANCE;

    const admitFront = s.valve > LAP;
    const exhaustFront = s.valve < 0;
    if (s.admitFront && !admitFront) measuredCutoff = (Q_MAX - q) / (2 * CRANK);
    if (!s.exhaustFront && exhaustFront) beats++;
    s.admitFront = admitFront;
    s.exhaustFront = exhaustFront;
    if (admitFront || exhaustFront) s.chargeFront = (admitFront ? boiler : BLAST) * lengthFront;
    s.front = s.chargeFront / lengthFront;

    const admitBack = s.valve < -LAP;
    const exhaustBack = s.valve > 0;
    if (s.admitBack && !admitBack) measuredCutoff = (q - Q_MIN) / (2 * CRANK);
    if (!s.exhaustBack && exhaustBack) beats++;
    s.admitBack = admitBack;
    s.exhaustBack = exhaustBack;
    if (admitBack || exhaustBack) s.chargeBack = (admitBack ? boiler : BLAST) * lengthBack;
    s.back = s.chargeBack / lengthBack;

    const slope = -CRANK * sin - (CRANK * CRANK * sin * cos) / root;
    return (s.back - s.front) * AREA * slope;
  };

  const start = (): void => {
    reverse = DEFAULTS.reverse;
    cutoff = DEFAULTS.cutoff;
    regulator = DEFAULTS.regulator;
    lever = target();
    omega = START_SPEED;
    theta = rng.range(0, TAU);
    travel = 0;
    turns = 0;
    torque = 0;
    for (const s of sides) {
      s.admitFront = s.admitBack = s.exhaustFront = s.exhaustBack = false;
      s.chargeFront = s.chargeBack = 0;
    }
    // Settle the steam cycle at the starting position, then forget the events that settling raised.
    evaluate(sides[0], theta, BOILER * regulator);
    evaluate(sides[1], theta - Math.PI / 2, BOILER * regulator);
    beats = 0;
    measuredCutoff = cutoff;
  };

  const m: ValveGearModel = {
    get reverse() {
      return reverse;
    },
    set reverse(v: boolean) {
      reverse = v;
    },
    get cutoff() {
      return cutoff;
    },
    set cutoff(v: number) {
      cutoff = Math.min(CUTOFF_MAX, Math.max(CUTOFF_MIN, v));
    },
    get regulator() {
      return regulator;
    },
    set regulator(v: number) {
      regulator = Math.min(1, Math.max(REGULATOR_MIN, v));
    },
    get lever() {
      return lever;
    },
    get wheelAngle() {
      return theta;
    },
    get travel() {
      return travel;
    },
    get wheelSpeed() {
      return omega;
    },
    get exhaustBeats() {
      return beats;
    },
    get sides() {
      return sides;
    },
    step(dt) {
      const want = target();
      const move = LEVER_RATE * dt;
      lever = Math.abs(want - lever) <= move ? want : lever + Math.sign(want - lever) * move;
      const boiler = BOILER * regulator;
      torque = evaluate(sides[0], theta, boiler) + evaluate(sides[1], theta - Math.PI / 2, boiler);
      // The linear drag is taken implicitly so that a stiff setting cannot make the speed oscillate.
      omega = (omega + ((torque - STATIC_DRAG * Math.tanh(omega / 0.05)) / INERTIA) * dt) / (1 + (DRAG / INERTIA) * dt);
      theta += omega * dt;
      if (theta >= TAU) theta -= TAU;
      else if (theta < 0) theta += TAU;
      travel += omega * WHEEL_RADIUS * dt;
      turns += (Math.abs(omega) * dt) / TAU;
    },
    reset() {
      start();
    },
    get metrics(): Metrics {
      const direction = Math.abs(omega) < MOVING ? 0 : Math.sign(omega);
      return {
        wheelAngle: theta,
        wheelSpeed: omega,
        travelSpeed: omega * WHEEL_RADIUS,
        travel,
        wheelTurns: turns,
        travelDirection: direction,
        reverserLever: lever,
        cutoff,
        measuredCutoff,
        regulator,
        exhaustBeats: beats,
        beatsPerTurn: turns > 0.5 ? beats / turns : 4,
        valveDisplacement: sides[0].valve,
        crossheadOffset: sides[0].crosshead,
        wheelTorque: torque,
        pressureFront: sides[0].front,
        pressureBack: sides[0].back,
      };
    },
    get criterion() {
      const direction = Math.abs(omega) < MOVING ? 0 : Math.sign(omega);
      const wanted = reverse ? -1 : 1;
      const perTurn = turns > 1 ? beats / turns : 4;
      const met = direction === wanted && Math.abs(perTurn - 4) < 0.35;
      return {
        met,
        detail: `wheels ${omega.toFixed(2)} rad/s (${direction}) vs reverser ${wanted}, lever ${lever.toFixed(2)}, cut-off ${(measuredCutoff * 100).toFixed(0)}% of ${(cutoff * 100).toFixed(0)}%, ${perTurn.toFixed(2)} beats per turn`,
      };
    },
  };
  start();
  return m;
}
