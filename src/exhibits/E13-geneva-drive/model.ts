import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

/** Slots in the driven wheel. */
export const SLOTS = 6;
/** The wheel's index step: one slot pitch, 60°. */
export const PITCH = (2 * Math.PI) / SLOTS;
/** Pin radius over centre distance, sin(π/N). It makes the pin enter each slot tangentially. */
export const LAMBDA = Math.sin(Math.PI / SLOTS);
/** Crank angle either side of the line of centres during which the pin is in a slot (60° for six slots). */
export const ENGAGE = Math.PI / 2 - Math.PI / SLOTS;
/** Input speed at the start, rad/s. */
export const DEFAULT_SPEED = 2;

/** Wheel angle (rad, within ±π/N) for crank angle `theta` measured from the line of centres. */
export function wheelAngleAt(theta: number): number {
  if (Math.abs(theta) < ENGAGE) return Math.atan2(LAMBDA * Math.sin(theta), 1 - LAMBDA * Math.cos(theta));
  return theta > 0 ? Math.PI / SLOTS : -Math.PI / SLOTS;
}

/** Wheel angle after `turns` completed crank wraps. In the dwell it is an exact multiple of 30°, so wraps add no rounding. */
function wheelAt(turns: number, theta: number): number {
  if (Math.abs(theta) < ENGAGE) return turns * PITCH + wheelAngleAt(theta);
  return (2 * turns + (theta > 0 ? 1 : -1)) * (Math.PI / SLOTS);
}

export interface GenevaModel extends ExhibitModel {
  /** Input crank speed in rad/s. */
  speed: number;
  reversed: boolean;
  /** Crank angle in [-π, π), 0 where the pin is nearest the wheel centre. */
  readonly crankAngle: number;
  /** Wheel angle (unwrapped) relative to its starting index. */
  readonly wheelAngle: number;
  readonly engaged: boolean;
  /** Counts of pin entries into and exits out of a slot, for sounds. */
  readonly entries: number;
  readonly exits: number;
}

export function createModel(rng: RngStream): GenevaModel {
  let theta = 0;
  let turnsCrossed = 0;
  let total = 0;
  let wheel = 0;
  let wheelSpeed = 0;
  let engaged = false;
  let entries = 0;
  let exits = 0;
  let completedTurns = 0;
  let wheelAtTurn = 0;
  let baselined = false;
  let lastAdvance = 0;
  let dwellStart = 0;
  let dwellDrift = 0;
  let maxDwellDrift = 0;

  const begin = (): void => {
    // Start in the dwell, a little before the pin reaches the wheel.
    theta = -ENGAGE - rng.range(0.2, 1);
    turnsCrossed = 0;
    total = 0;
    wheel = wheelAt(turnsCrossed, theta);
    wheelSpeed = 0;
    engaged = false;
    entries = 0;
    exits = 0;
    completedTurns = 0;
    baselined = false;
    wheelAtTurn = wheel;
    lastAdvance = 0;
    dwellStart = wheel;
    dwellDrift = 0;
    maxDwellDrift = 0;
  };

  const m: GenevaModel = {
    speed: DEFAULT_SPEED,
    reversed: false,
    get crankAngle() {
      return theta;
    },
    get wheelAngle() {
      return wheel;
    },
    get engaged() {
      return engaged;
    },
    get entries() {
      return entries;
    },
    get exits() {
      return exits;
    },
    step(dt) {
      const delta = (m.reversed ? -1 : 1) * m.speed * dt;
      const before = wheel;
      theta += delta;
      total += delta;
      const wrapped = theta >= Math.PI ? 1 : theta < -Math.PI ? -1 : 0;
      if (wrapped !== 0) {
        theta -= wrapped * 2 * Math.PI;
        turnsCrossed += wrapped;
        // The first wrap only sets the baseline; later wraps close a whole input turn.
        const atWrap = wheelAt(turnsCrossed, theta);
        if (baselined) {
          completedTurns++;
          lastAdvance = Math.abs(atWrap - wheelAtTurn);
        }
        wheelAtTurn = atWrap;
        baselined = true;
      }
      wheel = wheelAt(turnsCrossed, theta);
      wheelSpeed = (wheel - before) / dt;
      const nowEngaged = Math.abs(theta) < ENGAGE;
      if (nowEngaged && !engaged) entries++;
      if (!nowEngaged) {
        if (engaged) {
          exits++;
          dwellStart = wheel;
          dwellDrift = 0;
        } else {
          dwellDrift = Math.max(dwellDrift, Math.abs(wheel - dwellStart));
          maxDwellDrift = Math.max(maxDwellDrift, dwellDrift);
        }
      }
      engaged = nowEngaged;
    },
    reset() {
      m.speed = DEFAULT_SPEED;
      m.reversed = false;
      begin();
    },
    get metrics(): Metrics {
      return {
        slots: SLOTS,
        inputAngle: total,
        inputTurns: total / (2 * Math.PI),
        inputSpeed: m.speed,
        outputAngle: wheel,
        outputSpeed: wheelSpeed,
        completedTurns,
        lastTurnAdvance: lastAdvance,
        locked: !engaged,
        maxDwellDrift,
        indexCount: entries,
      };
    },
    get criterion() {
      const advanceOk = completedTurns === 0 || Math.abs(lastAdvance - PITCH) < 1e-9;
      const lockedOk = maxDwellDrift < 1e-9;
      return {
        met: advanceOk && lockedOk,
        detail: `${completedTurns} turns, last advance ${lastAdvance.toFixed(6)} rad vs ${PITCH.toFixed(6)}, dwell drift ${maxDwellDrift.toExponential(2)} rad`,
      };
    },
  };
  begin();
  return m;
}
