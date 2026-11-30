import type { Metrics } from "../../core/registry";
import type { ExhibitModel } from "../types";

/**
 * A 4-bit binary adder built from five rocker flip-flops, as a marble counter.
 * The register holds A as rocker states. Each set bit of B drops one marble on that bit's rocker. A marble that
 * meets a rocker tipped to "0" rolls out and flips it to "1"; one that meets a rocker tipped to "1" rolls down the
 * carry chute to the next rocker and flips it to "0". Carries ripple up by themselves; the fifth rocker is the
 * carry-out. Everything below is geometry and gravity: no result is looked up.
 */

export const DATA_BITS = 4;
/** Four data rockers plus the carry-out rocker. */
export const BITS = DATA_BITS + 1;
export const PAIRS = 256;

const G = 9.80665;
/** A solid ball rolling down an incline accelerates at 5/7 of g sin(angle). */
const ROLLING = 5 / 7;

/** Geometry in metres, in the exhibit's frame: x across the hall, y up from the plinth top. */
export const PITCH_X = 0.3;
export const PITCH_Y = 0.17;
export const MARBLE_RADIUS = 0.02;
/** Where a marble lands on the rocker of bit `j`. */
export const landX = (j: number): number => 0.6 - PITCH_X * j;
export const landY = (j: number): number => 1.3 - PITCH_Y * j + 0.045;
/** Free fall from the hopper outlet onto the rocker. */
export const FEED_HEIGHT = 0.28;
/** Horizontal offsets of the two exits of a rocker. */
export const EXIT_OFFSET = 0.07;
export const EXIT_RISE = -0.025;
export const TRAY_Y = 0.1;

const CARRY_DX = PITCH_X - EXIT_OFFSET;
const CARRY_DY = PITCH_Y + EXIT_RISE;
export const CARRY_LENGTH = Math.hypot(CARRY_DX, CARRY_DY);
const CARRY_SLOPE = CARRY_DY / CARRY_LENGTH;
export const CARRY_TIME = Math.sqrt((2 * CARRY_LENGTH) / (ROLLING * G * CARRY_SLOPE));
export const FEED_TIME = Math.sqrt((2 * FEED_HEIGHT) / G);
/** Height of the exit above the tray, so the fall time of a marble that leaves bit `j`. */
export const outDrop = (j: number): number => landY(j) + EXIT_RISE - TRAY_Y;
export const outTime = (j: number): number => Math.sqrt((2 * outDrop(j)) / G);

/** Seconds a rocker takes to tip over; a marble that arrives sooner waits at its inlet. */
export const FLIP_TIME = 0.12;
export const TILT = 0.35;
const TILT_RATE = (2 * TILT) / FLIP_TIME;
/** Time to set the register to A before the B marbles are released, and the gap between hoppers. */
const LOAD_TIME = 0.2;
const STAGGER = 0.05;

export const MODES = ["sweep", "manual"] as const;
export type Mode = (typeof MODES)[number];
export const CYCLE_MIN = 0.5;
export const CYCLE_MAX = 6;
export const CYCLE_DEFAULT = 2.5;

/** What a marble in flight is doing: falling from its hopper, rolling to the next rocker, or leaving for the tray. */
export const FEED = 0;
export const CARRY = 1;
export const OUT = 2;

/** A marble in flight. `bit` is the rocker it is heading for (feed, carry) or leaving (out). */
export interface Marble {
  active: boolean;
  kind: number;
  bit: number;
  /** Time it left, and the time it reaches the end of its path. */
  t0: number;
  t1: number;
}

export interface AdderModel extends ExhibitModel {
  mode: Mode;
  inputA: number;
  inputB: number;
  /** The least time one addition takes, in seconds. */
  cycleTime: number;
  readonly marbles: readonly Marble[];
  /** 0 or 1, as the rocker is set right now. */
  rockerState(bit: number): number;
  /** Tilt in radians; positive lowers the carry side. */
  rockerAngle(bit: number): number;
  /** Whether a B marble still waits in the hopper above `bit`. */
  hopperLoaded(bit: number): boolean;
  /** 0 to 1 along the marble's path; 1 while it waits at a busy rocker. */
  progress(marble: Marble): number;
  readonly rockerFlips: number;
  readonly marblesCollected: number;
}

export function createModel(): AdderModel {
  const state = new Uint8Array(BITS);
  const angle = new Float64Array(BITS);
  const freeAt = new Float64Array(BITS);
  const releaseAt = new Float64Array(DATA_BITS);
  const verified = new Uint8Array(PAIRS);
  const marbles: Marble[] = Array.from({ length: 16 }, () => ({ active: false, kind: FEED, bit: 0, t0: 0, t1: 0 }));

  let time = 0;
  let cycleStart = 0;
  let sweepIndex = 0;
  let a = 0;
  let b = 0;
  let recorded = false;
  let flips = 0;
  let collected = 0;
  let carries = 0;
  let additions = 0;
  let errors = 0;
  let pairsVerified = 0;
  let lastSum = 0;
  let lastExpected = 0;
  let lastCorrect = false;
  let settleTime = 0;

  const target = (bit: number): number => (state[bit] === 1 ? TILT : -TILT);

  function launch(kind: number, bit: number, t1: number): void {
    const slot = marbles.find((m) => !m.active);
    if (slot === undefined) throw new Error("E38: more marbles in flight than the machine can hold");
    slot.active = true;
    slot.kind = kind;
    slot.bit = bit;
    slot.t0 = time;
    slot.t1 = t1;
  }

  function startCycle(): void {
    if (m.mode === "sweep") {
      a = sweepIndex % 16;
      b = Math.floor(sweepIndex / 16);
      sweepIndex = (sweepIndex + 1) % PAIRS;
      m.inputA = a;
      m.inputB = b;
    } else {
      a = Math.round(m.inputA);
      b = Math.round(m.inputB);
    }
    cycleStart = time;
    recorded = false;
    for (let j = 0; j < BITS; j++) {
      const want = j < DATA_BITS ? (a >> j) & 1 : 0;
      if (state[j] !== want) {
        state[j] = want;
        flips++;
        freeAt[j] = time + FLIP_TIME;
      }
    }
    for (let j = 0; j < DATA_BITS; j++) releaseAt[j] = (b >> j) & 1 ? time + LOAD_TIME + STAGGER * j : -1;
  }

  function arrive(marble: Marble): void {
    const j = marble.bit;
    if (marble.kind === OUT) {
      marble.active = false;
      collected++;
      return;
    }
    const before = state[j] as number;
    state[j] = before ^ 1;
    flips++;
    freeAt[j] = time + FLIP_TIME;
    if (before === 1 && j < BITS - 1) {
      carries++;
      marble.kind = CARRY;
      marble.bit = j + 1;
      marble.t0 = time;
      marble.t1 = time + CARRY_TIME;
    } else {
      marble.kind = OUT;
      marble.bit = j;
      marble.t0 = time;
      marble.t1 = time + outTime(j);
    }
  }

  function settled(): boolean {
    if (time < cycleStart + LOAD_TIME) return false;
    for (let j = 0; j < DATA_BITS; j++) if (releaseAt[j] >= 0) return false;
    for (const marble of marbles) if (marble.active) return false;
    for (let j = 0; j < BITS; j++) if (time < freeAt[j]) return false;
    return true;
  }

  function record(): void {
    let sum = 0;
    for (let j = 0; j < BITS; j++) sum += (state[j] as number) << j;
    lastSum = sum;
    lastExpected = a + b;
    lastCorrect = sum === lastExpected;
    additions++;
    settleTime = time - cycleStart;
    if (lastCorrect) {
      const pair = a + 16 * b;
      if (verified[pair] === 0) {
        verified[pair] = 1;
        pairsVerified++;
      }
    } else errors++;
    recorded = true;
  }

  const m: AdderModel = {
    mode: "sweep",
    inputA: 0,
    inputB: 0,
    cycleTime: CYCLE_DEFAULT,
    marbles,
    rockerState: (bit) => state[bit] as number,
    rockerAngle: (bit) => angle[bit] as number,
    hopperLoaded: (bit) => bit < DATA_BITS && (releaseAt[bit] as number) >= 0,
    progress(marble) {
      const span = marble.t1 - marble.t0;
      return span > 0 ? Math.min(1, Math.max(0, (time - marble.t0) / span)) : 1;
    },
    get rockerFlips() {
      return flips;
    },
    get marblesCollected() {
      return collected;
    },
    step(dt) {
      time += dt;
      for (let j = 0; j < BITS; j++) {
        const err = target(j) - (angle[j] as number);
        const move = TILT_RATE * dt;
        angle[j] = (angle[j] as number) + (Math.abs(err) <= move ? err : Math.sign(err) * move);
      }
      for (let j = 0; j < DATA_BITS; j++) {
        if ((releaseAt[j] as number) >= 0 && time >= (releaseAt[j] as number)) {
          releaseAt[j] = -1;
          launch(FEED, j, time + FEED_TIME);
        }
      }
      for (const marble of marbles) {
        if (!marble.active || time < marble.t1) continue;
        if (marble.kind !== OUT && time < (freeAt[marble.bit] as number)) continue;
        arrive(marble);
      }
      if (!recorded) {
        if (settled()) record();
      } else if (time >= cycleStart + m.cycleTime) startCycle();
    },
    reset() {
      time = 0;
      cycleStart = 0;
      sweepIndex = 0;
      a = 0;
      b = 0;
      flips = 0;
      collected = 0;
      carries = 0;
      additions = 0;
      errors = 0;
      pairsVerified = 0;
      lastSum = 0;
      lastExpected = 0;
      lastCorrect = false;
      settleTime = 0;
      state.fill(0);
      angle.fill(-TILT);
      freeAt.fill(0);
      releaseAt.fill(-1);
      verified.fill(0);
      for (const marble of marbles) marble.active = false;
      m.mode = "sweep";
      m.inputA = 0;
      m.inputB = 0;
      m.cycleTime = CYCLE_DEFAULT;
      startCycle();
    },
    get metrics(): Metrics {
      let register = 0;
      for (let j = 0; j < BITS; j++) register += (state[j] as number) << j;
      return {
        inputA: a,
        inputB: b,
        mode: m.mode,
        cycleTime: m.cycleTime,
        sum: lastSum,
        expectedSum: lastExpected,
        sumCorrect: lastCorrect,
        register,
        bits: Array.from(state),
        additions,
        errors,
        pairsVerified,
        carries,
        rockerFlips: flips,
        marblesInFlight: marbles.filter((x) => x.active).length,
        settleTime,
      };
    },
    get criterion() {
      return {
        met: errors === 0,
        detail: `${additions} additions, ${errors} wrong, ${pairsVerified} of ${PAIRS} pairs verified`,
      };
    },
  };
  m.reset();
  return m;
}
