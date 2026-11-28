import type { Metrics } from "../../core/registry";
import type { ExhibitModel } from "../types";

/** Wheels in the accumulator; the units wheel is index 0 and the carry out of the last one leaves the machine. */
export const WHEELS = 6;
/** Rim teeth are counted in ticks so that the arithmetic is exact: one digit is this many ticks of a wheel. */
export const TICKS_PER_DIGIT = 24;
export const TICKS_PER_TURN = 10 * TICKS_PER_DIGIT;
/** The machine holds numbers 0 to 999999. */
export const CAPACITY = 10 ** WHEELS;
/** How far the sautoir (the falling carry lever) advances the next wheel in one fixed step, in ticks. */
export const CARRY_TICKS_PER_STEP = 2;
/** Entry speed is the stylus speed in ticks per fixed step: 1 turns a wheel at 5 digits per second. */
export const ENTRY_SPEED = { min: 1, max: 4, start: 1 } as const;
export const ADDEND = { min: 0, max: CAPACITY - 1, start: 1 } as const;
/** Fixed steps (1/120 s) before the first automatic addition, and between additions. */
export const FIRST_ADD_STEPS = 120;
export const REPEAT_STEPS = 240;
/** The accumulator at the start: the case the criterion names. */
export const START_VALUE = CAPACITY - 1;

/** Sums the digits in the wheels. Wheel i carries weight 10^i. */
function valueOf(ticks: readonly number[]): number {
  let v = 0;
  for (let i = WHEELS - 1; i >= 0; i--) v = v * 10 + Math.floor((ticks[i] ?? 0) / TICKS_PER_DIGIT);
  return v;
}

/** Splits a number into its decimal digits, units first. */
function digitsOf(n: number): number[] {
  const out: number[] = [];
  let rest = n;
  for (let i = 0; i < WHEELS; i++) {
    out.push(rest % 10);
    rest = Math.floor(rest / 10);
  }
  return out;
}

/**
 * Pascal's adding machine: six decimal wheels. Entering a digit turns that wheel by the digit; when a wheel passes 9 → 0 its
 * carry pin releases a sautoir, which falls and pushes the next wheel on by one digit, so a carry can ripple along the machine.
 * The sum the wheels reach is compared with ordinary integer arithmetic.
 */
export interface PascalineModel extends ExhibitModel {
  /** The number entered by the next addition. */
  addend: number;
  /** Repeats the addition automatically. */
  autoAdd: boolean;
  /** Stylus speed in ticks per fixed step. */
  entrySpeed: number;
  /** Position of each wheel in ticks, 0 to TICKS_PER_TURN - 1; digit = floor(ticks / TICKS_PER_DIGIT). */
  readonly wheelTicks: readonly number[];
  /** How many times each wheel has carried (passed 9 → 0). */
  readonly carryCounts: readonly number[];
  /** Raised amount of the sautoir after each wheel, 0 resting to 1 fully lifted. */
  sautoirLift(wheel: number): number;
  /** Adds `addend` now, or as soon as the wheels are still. */
  add(): void;
  /** Turns the wheels by hand to 999999 (the nines) or to 000000. */
  setWheels(value: number): void;
  readonly busy: boolean;
}

const clampInt = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(v)));

interface Check {
  expected: number;
  carryOut: number;
}

export function createModel(): PascalineModel {
  const ticks: number[] = new Array<number>(WHEELS).fill(0);
  /** Ticks still to be entered on each wheel by the stylus. */
  const entering: number[] = new Array<number>(WHEELS).fill(0);
  /** Ticks each wheel still has to be advanced by the sautoir below it; index WHEELS is the carry leaving the machine. */
  const falling: number[] = new Array<number>(WHEELS + 1).fill(0);
  const carryCounts: number[] = new Array<number>(WHEELS).fill(0);
  const rolled: boolean[] = new Array<boolean>(WHEELS).fill(false);

  let addend: number = ADDEND.start;
  let autoAdd = true;
  let speed: number = ENTRY_SPEED.start;
  let countdown: number = FIRST_ADD_STEPS;
  let requested = false;
  let check: Check | null = null;

  let additions = 0;
  let wrongSums = 0;
  let carryOuts = 0;
  let carryOutsThisAdd = 0;
  let lastAddend = 0;
  let lastSum = 0;
  let lastExpected = 0;
  let lastRolledWheels = 0;

  const isBusy = (): boolean => entering.some((e) => e > 0) || falling.some((f) => f > 0);

  const setWheels = (value: number): void => {
    const digits = digitsOf(clampInt(value, 0, CAPACITY - 1));
    for (let i = 0; i < WHEELS; i++) {
      ticks[i] = (digits[i] ?? 0) * TICKS_PER_DIGIT;
      entering[i] = 0;
    }
    falling.fill(0);
    check = null;
  };

  const begin = (): void => {
    const now = valueOf(ticks);
    check = { expected: (now + addend) % CAPACITY, carryOut: Math.floor((now + addend) / CAPACITY) };
    lastAddend = addend;
    carryOutsThisAdd = 0;
    rolled.fill(false);
    digitsOf(addend).forEach((d, i) => {
      entering[i] = d * TICKS_PER_DIGIT;
    });
    requested = false;
  };

  const finish = (): void => {
    if (check === null) return;
    lastSum = valueOf(ticks);
    lastExpected = check.expected;
    lastRolledWheels = rolled.filter(Boolean).length;
    additions += 1;
    if (lastSum !== check.expected || carryOutsThisAdd !== check.carryOut) wrongSums += 1;
    check = null;
    countdown = REPEAT_STEPS;
  };

  const turn = (wheel: number, amount: number): void => {
    if (amount === 0) return;
    let t = (ticks[wheel] ?? 0) + amount;
    if (t >= TICKS_PER_TURN) {
      t -= TICKS_PER_TURN;
      // The carry pin passes the sautoir: it falls and will push the next wheel one digit.
      falling[wheel + 1] = (falling[wheel + 1] ?? 0) + TICKS_PER_DIGIT;
      carryCounts[wheel] = (carryCounts[wheel] ?? 0) + 1;
      rolled[wheel] = true;
      if (wheel === WHEELS - 1) {
        carryOuts += 1;
        carryOutsThisAdd += 1;
      }
    }
    ticks[wheel] = t;
  };

  const reset = (): void => {
    setWheels(START_VALUE);
    carryCounts.fill(0);
    rolled.fill(false);
    addend = ADDEND.start;
    autoAdd = true;
    speed = ENTRY_SPEED.start;
    countdown = FIRST_ADD_STEPS;
    requested = false;
    additions = 0;
    wrongSums = 0;
    carryOuts = 0;
    carryOutsThisAdd = 0;
    lastAddend = 0;
    lastSum = START_VALUE;
    lastExpected = START_VALUE;
    lastRolledWheels = 0;
  };

  const m: PascalineModel = {
    get addend() {
      return addend;
    },
    set addend(v) {
      addend = clampInt(v, ADDEND.min, ADDEND.max);
    },
    get autoAdd() {
      return autoAdd;
    },
    set autoAdd(v) {
      autoAdd = v;
    },
    get entrySpeed() {
      return speed;
    },
    set entrySpeed(v) {
      speed = clampInt(v, ENTRY_SPEED.min, ENTRY_SPEED.max);
    },
    get wheelTicks() {
      return ticks;
    },
    get carryCounts() {
      return carryCounts;
    },
    get busy() {
      return isBusy();
    },
    sautoirLift(wheel) {
      const pending = falling[wheel + 1] ?? 0;
      if (pending > 0) return Math.min(1, pending / TICKS_PER_DIGIT);
      return Math.max(0, ((ticks[wheel] ?? 0) - 9 * TICKS_PER_DIGIT) / TICKS_PER_DIGIT);
    },
    add() {
      requested = true;
    },
    setWheels,
    step() {
      if (!isBusy()) {
        if (check !== null) finish();
        if (!requested && autoAdd && countdown > 0) countdown -= 1;
        if (requested || (autoAdd && countdown === 0)) {
          begin();
        }
      }
      for (let i = 0; i < WHEELS; i++) {
        const stylus = Math.min(speed, entering[i] ?? 0);
        const push = Math.min(CARRY_TICKS_PER_STEP, falling[i] ?? 0);
        entering[i] = (entering[i] ?? 0) - stylus;
        falling[i] = (falling[i] ?? 0) - push;
        turn(i, stylus + push);
      }
      // The carry that leaves the last wheel has nothing to push: it simply drops.
      falling[WHEELS] = Math.max(0, (falling[WHEELS] ?? 0) - CARRY_TICKS_PER_STEP);
    },
    reset,
    get metrics(): Metrics {
      const value = valueOf(ticks);
      return {
        value,
        digits: digitsOf(value),
        addend,
        lastAddend,
        lastSum,
        lastExpected,
        additions,
        wrongSums,
        carries: carryCounts.reduce((a, b) => a + b, 0),
        carryOuts,
        lastRolledWheels,
        entrySpeed: speed,
        autoAdd,
        busy: isBusy(),
      };
    },
    get criterion() {
      const met = additions > 0 && wrongSums === 0;
      return { met, detail: `${additions} additions, ${wrongSums} wrong; last ${lastAddend} gave ${lastSum}, expected ${lastExpected}, ${lastRolledWheels} wheels rolled` };
    },
  };
  reset();
  return m;
}
