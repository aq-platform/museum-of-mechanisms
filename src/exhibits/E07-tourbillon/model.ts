import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

const TAU = 2 * Math.PI;

/** The balance beats at 18 000 vibrations an hour: 2.5 cycles a second, five beats a second. */
export const BALANCE_HZ = 2.5;
/** Teeth of the escape wheel; each beat lets it advance half a tooth pitch. */
export const ESCAPE_TEETH = 15;
/** The stationary wheel at the cage axis and the escape pinion that rolls around it. Their ratio sets the cage rate. */
export const FIXED_TEETH = 120;
export const PINION_TEETH = 12;
/** The cage's own gear and the third wheel that drives it. */
export const CAGE_GEAR_TEETH = 60;
export const THIRD_TEETH = 12;
/** Tooth modules, in model metres: the escape pinion and stationary wheel are finer than the going train. */
export const ESCAPE_MODULE = 0.003;
export const TRAIN_MODULE = 0.0045;
/** Escape pinion turns this many times per turn of the cage, relative to the cage. */
export const PINION_TURNS_PER_CAGE_TURN = FIXED_TEETH / PINION_TEETH;
/** The design turn time of the cage, in seconds. */
export const CAGE_PERIOD = 60;

/** The balance's swing from rest to its extreme, in radians. */
export const AMPLITUDE_MIN = 3;
export const AMPLITUDE_MAX = 5;
export const AMPLITUDE_DEFAULT = 4.5;
/** The angle through which the balance's roller pin carries the lever while it delivers an impulse. */
export const LIFT_MIN = 0.5;
export const LIFT_MAX = 1.05;
export const LIFT_DEFAULT = 0.87;
/** The balance's amplitude follows the control with this time constant, in seconds. */
const AMPLITUDE_TAU = 0.6;
/** The criterion's tolerance on the cage's turn time and the balance's frequency. */
const TOLERANCE = 0.01;
/** The lever swing from the locked position, radians. */
export const FORK_SWING = 0.15;

/** The first beat starts with the balance at its extreme, at rest for an instant. */
const PHASE_START = 0.5;

const smooth = (x: number): number => x * x * (3 - 2 * x);

export interface TourbillonModel extends ExhibitModel {
  /** Balance swing amplitude that the visitor asked for; `amplitude` follows it. */
  amplitudeTarget: number;
  lift: number;
  readonly amplitude: number;
  /** Balance angle from its rest position, radians. */
  readonly balanceAngle: number;
  /** Escape wheel angle relative to the cage, radians. */
  readonly escapeAngle: number;
  /** Cage angle, radians, counted without wrapping. */
  readonly cageAngle: number;
  /** The lever's angle from its mid position, radians. */
  readonly forkAngle: number;
  /** Half teeth released since the start; one for each beat. */
  readonly beats: number;
  readonly cageTurns: number;
}

export function createModel(_rng: RngStream): TourbillonModel {
  let time = 0;
  let amplitude = AMPLITUDE_DEFAULT;
  let amplitudeTarget = AMPLITUDE_DEFAULT;
  let lift = LIFT_DEFAULT;
  /** Half-width of the impulse window, in beats, latched at each extreme so a change never moves a step mid-impulse. */
  let halfWindow = windowFor(AMPLITUDE_DEFAULT, LIFT_DEFAULT) / 2;
  let latch = 1;
  let release = 0;
  let balance = 0;
  let cage = 0;
  let beats = 0;
  let turns = 0;
  let lastTurnAt = 0;
  let cagePeriod = 0;
  let cycles = 0;
  let lastUpAt = Number.NaN;
  let frequency = 0;

  function windowFor(a: number, l: number): number {
    return (2 * Math.asin(Math.min(1, l / (2 * a)))) / Math.PI;
  }

  function evaluate(): void {
    const u = PHASE_START + 2 * BALANCE_HZ * time;
    const k = Math.round(u);
    const d = u - k;
    if (k !== latch) {
      latch = k;
      halfWindow = windowFor(amplitude, lift) / 2;
    }
    if (d <= -halfWindow) release = k - 1;
    else if (d >= halfWindow) release = k;
    else release = k - 1 + smooth((d + halfWindow) / (2 * halfWindow));
    balance = amplitude * Math.sin(Math.PI * u);
  }

  evaluate();

  const model: TourbillonModel = {
    get amplitudeTarget() {
      return amplitudeTarget;
    },
    set amplitudeTarget(v: number) {
      amplitudeTarget = Math.min(AMPLITUDE_MAX, Math.max(AMPLITUDE_MIN, v));
    },
    get lift() {
      return lift;
    },
    set lift(v: number) {
      lift = Math.min(LIFT_MAX, Math.max(LIFT_MIN, v));
    },
    get amplitude() {
      return amplitude;
    },
    get balanceAngle() {
      return balance;
    },
    get escapeAngle() {
      return (release * Math.PI) / ESCAPE_TEETH;
    },
    get cageAngle() {
      return cage;
    },
    get forkAngle() {
      return FORK_SWING * Math.cos(Math.PI * release);
    },
    get beats() {
      return beats;
    },
    get cageTurns() {
      return turns;
    },
    step(dt) {
      const previousTime = time;
      const previousBalance = balance;
      const previousCage = cage;
      time += dt;
      amplitude += (amplitudeTarget - amplitude) * (1 - Math.exp(-dt / AMPLITUDE_TAU));
      evaluate();
      // The escape wheel rolls round the stationary wheel, so the cage turns by the wheel's turn over the gear ratio.
      cage = (release * Math.PI) / ESCAPE_TEETH / PINION_TURNS_PER_CAGE_TURN;
      beats = Math.max(beats, Math.floor(release));
      if (previousBalance < 0 && balance >= 0) {
        const at = previousTime + (dt * -previousBalance) / (balance - previousBalance);
        if (!Number.isNaN(lastUpAt)) frequency = 1 / (at - lastUpAt);
        lastUpAt = at;
        cycles++;
      }
      while (cage >= (turns + 1) * TAU) {
        const at = previousTime + (dt * ((turns + 1) * TAU - previousCage)) / (cage - previousCage);
        cagePeriod = at - lastTurnAt;
        lastTurnAt = at;
        turns++;
      }
    },
    reset() {
      time = 0;
      amplitude = AMPLITUDE_DEFAULT;
      amplitudeTarget = AMPLITUDE_DEFAULT;
      lift = LIFT_DEFAULT;
      halfWindow = windowFor(AMPLITUDE_DEFAULT, LIFT_DEFAULT) / 2;
      latch = 1;
      cage = 0;
      beats = 0;
      turns = 0;
      lastTurnAt = 0;
      cagePeriod = 0;
      cycles = 0;
      lastUpAt = Number.NaN;
      frequency = 0;
      evaluate();
    },
    get metrics(): Metrics {
      return {
        time,
        cageAngle: cage,
        cageTurns: turns,
        cagePeriod,
        cageRate: cagePeriod > 0 ? TAU / cagePeriod : 0,
        balanceAngle: balance,
        balanceAmplitude: amplitude,
        balanceCycles: cycles,
        balanceFrequency: frequency,
        escapeAngle: model.escapeAngle,
        beats,
        trainRatio: PINION_TURNS_PER_CAGE_TURN,
        escapeTeeth: ESCAPE_TEETH,
        lift,
        impulseFraction: 2 * halfWindow,
      };
    },
    get criterion() {
      const periodOk = turns >= 1 && Math.abs(cagePeriod - CAGE_PERIOD) <= TOLERANCE * CAGE_PERIOD;
      const frequencyOk = cycles >= 2 && Math.abs(frequency - BALANCE_HZ) <= TOLERANCE * BALANCE_HZ;
      return {
        met: periodOk && frequencyOk && amplitude > 0,
        detail: `cage turn ${cagePeriod.toFixed(3)} s of ${CAGE_PERIOD} s (${turns} turns), balance ${frequency.toFixed(3)} Hz at amplitude ${amplitude.toFixed(2)} rad`,
      };
    },
  };
  return model;
}
