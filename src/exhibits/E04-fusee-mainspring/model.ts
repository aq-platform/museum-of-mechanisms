import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

/** Radius of the spring barrel where the chain rides, in metres. */
export const BARREL_RADIUS = 0.08;
/** Chain radius at the narrow end of the cone, in metres. */
export const CONE_MIN_RADIUS = 0.03;
/** Turns of chain the cone carries. */
export const FUSEE_TURNS = 8;
/** Turns the mainspring is wound when the fusee is fully wound. */
export const SPRING_TURNS_FULL = 6;
/** Mainspring stiffness near the relaxed state, in N·m per turn. */
const SPRING_RATE = 0.5;
/** How much the spring's torque curve bends over: a wound spring gives a little less than a straight line. */
const SPRING_SAG = 0.05;
/** The criterion: output torque stays within this fraction of its starting value. */
export const OUTPUT_TOLERANCE = 0.05;
/** The chain may differ this much, in metres, between what left the cone and what reached the barrel. */
export const CHAIN_TOLERANCE = 0.001;

export const TRAIN_RATE_MIN = 0.2;
export const TRAIN_RATE_MAX = 1.5;
export const TRAIN_RATE_DEFAULT = 0.5;
/** Speed of the fusee while the key winds it back, in rad/s. */
const WIND_RATE = 10;

const TWO_PI = 2 * Math.PI;
/** The cone is cut with this many radius stations per turn; between them the radius is straight. */
const STATIONS_PER_TURN = 4;
const STATIONS = FUSEE_TURNS * STATIONS_PER_TURN;
const STATION_STEP = TWO_PI / STATIONS_PER_TURN;
/** Fusee angle at which the chain has left the cone completely. */
export const FUSEE_END_ANGLE = FUSEE_TURNS * TWO_PI;

/** Torque of the mainspring, in N·m, when it holds `turns` turns of wind. */
export function springTorque(turns: number): number {
  const n = Math.max(0, turns);
  return SPRING_RATE * n * (1 - SPRING_SAG * n);
}

/** The torque the barrel would give the train through a plain drum of the cone's narrow radius. */
export function plainDrumTorque(springTurns: number): number {
  return (springTorque(springTurns) * CONE_MIN_RADIUS) / BARREL_RADIUS;
}

interface ConeDesign {
  /** Chain radius at each station. */
  readonly radius: Float64Array;
  /** Chain length that has left the cone by each station, ∫ r dφ. */
  readonly arc: Float64Array;
  /** Torque the cone is cut to deliver. */
  readonly torque: number;
}

/**
 * The maker's method: starting from the full spring, cut each station's radius so that radius × spring torque ÷ barrel
 * radius gives the same torque, allowing for the barrel turns the chain draws off between stations.
 */
function cutCone(): ConeDesign {
  const torque = (CONE_MIN_RADIUS * springTorque(SPRING_TURNS_FULL)) / BARREL_RADIUS;
  const radius = new Float64Array(STATIONS + 1);
  const arc = new Float64Array(STATIONS + 1);
  radius[0] = CONE_MIN_RADIUS;
  let turns = SPRING_TURNS_FULL;
  for (let i = 0; i < STATIONS; i++) {
    const r0 = radius[i] as number;
    // Barrel turns drawn off over one station: chain length ((r0 + r1) / 2 × step) over the barrel's circumference.
    const drawn = (r: number): number => (((r0 + r) / 2) * STATION_STEP) / (BARREL_RADIUS * TWO_PI);
    let r1 = r0;
    for (let k = 0; k < 80; k++) r1 = (torque * BARREL_RADIUS) / springTorque(turns - drawn(r1));
    turns -= drawn(r1);
    radius[i + 1] = r1;
    arc[i + 1] = (arc[i] as number) + ((r0 + r1) / 2) * STATION_STEP;
  }
  return { radius, arc, torque };
}

const CONE = cutCone();
/** Torque the fusee delivers when it is cut as designed, in N·m. */
export const DESIGN_TORQUE = CONE.torque;
/** Total chain length that leaves the cone in a full run-down, in metres. */
export const CONE_ARC_TOTAL = CONE.arc[STATIONS] as number;
/** Turns of the spring that a full run-down uses (the plot's x range). */
export const RUN_DOWN_TURNS = CONE_ARC_TOTAL / BARREL_RADIUS / TWO_PI;

function station(angle: number): { i: number; f: number } {
  const x = Math.min(STATIONS, Math.max(0, angle / STATION_STEP));
  const i = Math.min(STATIONS - 1, Math.floor(x));
  return { i, f: x - i };
}

/** Chain radius where the chain leaves the cone at fusee angle `angle`; a plain drum has one radius throughout. */
export function chainRadiusAt(angle: number, fusee: boolean): number {
  if (!fusee) return CONE_MIN_RADIUS;
  const { i, f } = station(angle);
  const r0 = CONE.radius[i] as number;
  return r0 + f * ((CONE.radius[i + 1] as number) - r0);
}

/** Chain length that has left the cone by fusee angle `angle`. */
export function chainArcAt(angle: number, fusee: boolean): number {
  if (!fusee) return CONE_MIN_RADIUS * Math.min(FUSEE_END_ANGLE, Math.max(0, angle));
  const { i, f } = station(angle);
  const r0 = CONE.radius[i] as number;
  const r1 = CONE.radius[i + 1] as number;
  const d = f * STATION_STEP;
  return (CONE.arc[i] as number) + r0 * d + ((r1 - r0) / (2 * STATION_STEP)) * d * d;
}

/** Total chain length on a full cone, or on a full plain drum. */
export function chainLengthTotal(fusee: boolean): number {
  return chainArcAt(FUSEE_END_ANGLE, fusee);
}

/** The fusee angle at which `arc` metres of chain have left the cone: the inverse of `chainArcAt`. */
export function angleAtChainArc(arc: number, fusee: boolean): number {
  if (!fusee) return Math.min(FUSEE_END_ANGLE, Math.max(0, arc / CONE_MIN_RADIUS));
  let lo = 0;
  let hi = FUSEE_END_ANGLE;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (chainArcAt(mid, true) < arc) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** A fusee and mainspring: a spring barrel, a chain, and a cone that evens out the pull. */
export interface FuseeModel extends ExhibitModel {
  /** Whether the cone is fitted; without it the chain runs on a plain drum. */
  readonly fusee: boolean;
  /** Fitting or removing the cone starts again from a fully wound spring. */
  setFusee(fitted: boolean): void;
  /** Fusee speed as the going train demands it, in rad/s. */
  trainRate: number;
  /** Wind again by itself as soon as the spring has run down. */
  autoWind: boolean;
  /** Turns the key: the fusee is wound back, drawing the chain from the barrel to the cone. */
  wind(): void;
  readonly fuseeAngle: number;
  readonly barrelAngle: number;
  readonly winding: boolean;
  readonly runDown: boolean;
  readonly springTurns: number;
  readonly outputTorque: number;
}

export function createModel(_rng: RngStream): FuseeModel {
  let fusee = true;
  let angle = 0;
  let barrel = 0;
  let winding = false;
  let runDown = false;
  let maxDeviation = 0;
  let lastRunDeviation = 0;
  let runs = 0;

  const springTurns = (): number => SPRING_TURNS_FULL - barrel / TWO_PI;
  const output = (): number => (winding || runDown ? 0 : (springTorque(springTurns()) / BARREL_RADIUS) * chainRadiusAt(angle, fusee));
  const chainOnBarrel = (): number => barrel * BARREL_RADIUS;
  const chainOnCone = (): number => chainLengthTotal(fusee) - chainArcAt(angle, fusee);
  const chainBalanceError = (): number => Math.abs(chainOnBarrel() + chainOnCone() - chainLengthTotal(fusee));

  /** Turns the fusee by `delta` rad; the chain moves between cone and barrel and the barrel turns with it. */
  const turn = (delta: number): void => {
    barrel += (chainRadiusAt(angle + delta / 2, fusee) * delta) / BARREL_RADIUS;
    angle += delta;
  };
  const beginRun = (): void => {
    maxDeviation = 0;
    runDown = false;
    winding = false;
  };
  const startWinding = (): void => {
    lastRunDeviation = maxDeviation;
    winding = angle > 0;
  };

  const m: FuseeModel = {
    trainRate: TRAIN_RATE_DEFAULT,
    autoWind: true,
    get fusee() {
      return fusee;
    },
    setFusee(fitted) {
      if (fitted === fusee) return;
      fusee = fitted;
      angle = 0;
      barrel = 0;
      beginRun();
    },
    wind() {
      if (!winding) startWinding();
    },
    get fuseeAngle() {
      return angle;
    },
    get barrelAngle() {
      return barrel;
    },
    get winding() {
      return winding;
    },
    get runDown() {
      return runDown;
    },
    get springTurns() {
      return springTurns();
    },
    get outputTorque() {
      return output();
    },
    step(dt) {
      if (winding) {
        turn(-Math.min(WIND_RATE * dt, angle));
        if (angle <= 0) {
          angle = 0;
          beginRun();
        }
        return;
      }
      if (runDown) {
        if (m.autoWind) startWinding();
        return;
      }
      const delta = Math.min(m.trainRate * dt, FUSEE_END_ANGLE - angle);
      turn(delta);
      maxDeviation = Math.max(maxDeviation, Math.abs(output() / DESIGN_TORQUE - 1));
      if (angle >= FUSEE_END_ANGLE) {
        runDown = true;
        lastRunDeviation = maxDeviation;
        runs++;
      }
    },
    reset() {
      fusee = true;
      angle = 0;
      barrel = 0;
      runs = 0;
      lastRunDeviation = 0;
      m.trainRate = TRAIN_RATE_DEFAULT;
      m.autoWind = true;
      beginRun();
    },
    get metrics(): Metrics {
      const n = springTurns();
      const out = output();
      return {
        fusee,
        winding,
        runDown,
        trainRate: m.trainRate,
        fuseeAngle: angle,
        barrelAngle: barrel,
        springTurns: n,
        turnsRunDown: SPRING_TURNS_FULL - n,
        springTorque: springTorque(n),
        outputTorque: out,
        designTorque: DESIGN_TORQUE,
        plainTorque: plainDrumTorque(n),
        torqueDeviation: winding || runDown ? 0 : out / DESIGN_TORQUE - 1,
        maxTorqueDeviation: maxDeviation,
        lastRunDeviation,
        plainSag: 1 - plainDrumTorque(n) / DESIGN_TORQUE,
        chainRadius: chainRadiusAt(angle, fusee),
        chainOnBarrel: chainOnBarrel(),
        chainOnCone: chainOnCone(),
        chainBalanceError: chainBalanceError(),
        runs,
      };
    },
    get criterion() {
      const balance = chainBalanceError();
      const met = fusee && maxDeviation <= OUTPUT_TOLERANCE && balance <= CHAIN_TOLERANCE;
      return {
        met,
        detail: `${fusee ? "fusee" : "plain drum"}: output torque within ${(maxDeviation * 100).toFixed(2)} % of ${DESIGN_TORQUE.toFixed(3)} N·m (limit ${OUTPUT_TOLERANCE * 100} %), chain balance ${(balance * 1000).toFixed(3)} mm`,
      };
    },
  };
  beginRun();
  return m;
}
