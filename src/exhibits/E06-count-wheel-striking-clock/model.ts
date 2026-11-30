import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import { speedRatio } from "../../lib/parts/involute";
import type { GearSpec } from "../../lib/parts/involute";
import type { ExhibitModel } from "../types";

const TAU = 2 * Math.PI;

/**
 * The motion work that turns the hour hand from the minute hand. Meshing gears share a module, so the two pairs
 * have different modules; they sit at the same centre distance because 12 + 36 and 12 + 48 differ in the ratio of their modules.
 */
export const MOTION_WORK = {
  minutePinion: { teeth: 12, module: 0.006 },
  idler: { teeth: 36, module: 0.006 },
  idlerPinion: { teeth: 12, module: 0.0048 },
  hourWheel: { teeth: 48, module: 0.0048 },
} as const satisfies Record<string, GearSpec>;

/** Hour hand turns per minute hand turn, from the tooth counts alone. */
export const HOUR_PER_MINUTE =
  Math.abs(speedRatio(MOTION_WORK.minutePinion, MOTION_WORK.idler)) * Math.abs(speedRatio(MOTION_WORK.idlerPinion, MOTION_WORK.hourWheel));

/** The count wheel has 78 steps (1 + 2 + ... + 12) and a notch after each of the triangular numbers. */
export const COUNT_STEPS = 78;
/** Step positions of the notches, 1, 3, 6, ... 78. The last is the same place as step 0. */
export const NOTCHES: readonly number[] = Array.from({ length: 12 }, (_, i) => ((i + 1) * (i + 2)) / 2);
/** Pins on the pin wheel: one hammer blow per pin passing. */
export const PIN_COUNT = 12;
/** Gear ratios of the strike train, from the pin wheel up to the fly. */
export const FLY_RATIO = (60 / 8) * (48 / 8);

/** Seconds between blows while the train runs, held steady by the fly. */
export const BLOW_INTERVAL = 0.3;
/** The warning begins this many minutes before the hour: the lifting piece raises the lever out of its notch. */
export const WARNING_MINUTES = 3;
/** Clock seconds that pass per simulated second. The fastest rate still leaves the longest strike (12 blows) time to finish. */
export const RATE_MIN = 60;
export const RATE_MAX = 600;
export const RATE_DEFAULT = 360;
/** Greatest angle the pin wheel lifts the hammer, radians. */
export const HAMMER_LIFT = 0.5;
const LEVER_SPEED = 8;
const HOUR_SECONDS = 3600;
const STEP_FRACTION_START = 0.75;

export type TrainState = "locked" | "warning" | "striking";

export interface CountWheelClockModel extends ExhibitModel {
  /** Clock seconds per simulated second the hands run at. */
  clockRate: number;
  /** Hurries the hands at the fastest rate until the next hour is reached. */
  advanceHour(): void;
  readonly trainState: TrainState;
  /** Total blows ever struck, for sounds. */
  readonly blows: number;
  /** Times the lever has been lifted out of its notch (the warning) or dropped into one, for sounds. */
  readonly leverEvents: number;
  /** Five-minute marks passed, for ticking sounds. */
  readonly ticks: number;
  /** Rotation of the minute pinion, radians, turned clockwise as seen from the front. */
  readonly minuteAngle: number;
  readonly hourAngle: number;
  /** Position of the count wheel in steps, continuous while a step is being made. */
  readonly countPosition: number;
  /** Rotation of the pin wheel, radians. */
  readonly pinWheelAngle: number;
  readonly flyAngle: number;
  /** Fraction 0..1 of the way to the next blow: the hammer is lifted this far. */
  readonly blowProgress: number;
  /** 0 with the lever in its notch, 1 lifted clear. */
  readonly leverLift: number;
}

/** First notch after step `position`, as a step count 1..78. */
export function notchAfter(position: number): number {
  for (const n of NOTCHES) if (n > position) return n;
  return COUNT_STEPS;
}

/** The hour 1..12 shown by hands at `clockSeconds` after 12 o'clock. */
export function hourShown(clockSeconds: number): number {
  return (Math.floor(clockSeconds / HOUR_SECONDS) % 12) || 12;
}

export function createModel(_rng: RngStream): CountWheelClockModel {
  let time = 0;
  let clockSeconds = 0;
  let clockRate = RATE_DEFAULT;
  let seeking = false;
  let state: TrainState = "locked";
  let position = 0;
  let target = notchAfter(0);
  let progress = 0;
  let blows = 0;
  let strikeBlows = 0;
  let strikeHour = 12;
  let lastBlows = 0;
  let lastHour = 0;
  let lastCorrect = true;
  let strikes = 0;
  let releases = 0;
  let mismatches = 0;
  let leverLift = 0;
  let leverEvents = 0;
  let byHour: number[] = new Array<number>(12).fill(0);

  function finishStrike(): void {
    state = "locked";
    progress = 0;
    leverEvents++;
    lastBlows = strikeBlows;
    lastHour = strikeHour;
    lastCorrect = strikeBlows === strikeHour;
    if (!lastCorrect) mismatches++;
    strikes++;
    byHour[strikeHour - 1] = strikeBlows;
  }

  function blow(): void {
    blows++;
    strikeBlows++;
    position++;
    if (position === target) {
      position %= COUNT_STEPS;
      finishStrike();
    }
  }

  const model: CountWheelClockModel = {
    get clockRate() {
      return clockRate;
    },
    set clockRate(value: number) {
      clockRate = Math.min(RATE_MAX, Math.max(RATE_MIN, value));
    },
    advanceHour() {
      seeking = true;
    },
    get trainState() {
      return state;
    },
    get blows() {
      return blows;
    },
    get leverEvents() {
      return leverEvents;
    },
    get ticks() {
      return Math.floor(clockSeconds / 300);
    },
    get minuteAngle() {
      return (clockSeconds / HOUR_SECONDS) * TAU;
    },
    get hourAngle() {
      return model.minuteAngle * HOUR_PER_MINUTE;
    },
    get countPosition() {
      const step = state === "striking" ? Math.max(0, (progress - STEP_FRACTION_START) / (1 - STEP_FRACTION_START)) : 0;
      return position + step;
    },
    get pinWheelAngle() {
      return (TAU * ((blows % PIN_COUNT) + progress)) / PIN_COUNT;
    },
    get flyAngle() {
      return model.pinWheelAngle * FLY_RATIO;
    },
    get blowProgress() {
      return progress;
    },
    get leverLift() {
      return leverLift;
    },
    step(dt) {
      time += dt;
      const before = clockSeconds;
      clockSeconds += (seeking ? RATE_MAX : clockRate) * dt;
      const minutesIn = (clockSeconds % HOUR_SECONDS) / 60;
      if (state === "locked" && minutesIn >= 60 - WARNING_MINUTES) {
        state = "warning";
        leverEvents++;
      }
      if (Math.floor(clockSeconds / HOUR_SECONDS) > Math.floor(before / HOUR_SECONDS)) {
        seeking = false;
        releases++;
        if (state !== "striking") {
          state = "striking";
          strikeHour = hourShown(clockSeconds);
          strikeBlows = 0;
          progress = 0;
          target = notchAfter(position);
        }
      }
      if (state === "striking") {
        progress += dt / BLOW_INTERVAL;
        while (state === "striking" && progress >= 1) {
          progress -= 1;
          blow();
        }
      }
      const want = state === "locked" ? 0 : 1;
      leverLift += Math.sign(want - leverLift) * Math.min(Math.abs(want - leverLift), LEVER_SPEED * dt);
    },
    reset() {
      time = 0;
      clockSeconds = 0;
      clockRate = RATE_DEFAULT;
      seeking = false;
      state = "locked";
      position = 0;
      target = notchAfter(0);
      progress = 0;
      blows = 0;
      strikeBlows = 0;
      strikeHour = 12;
      lastBlows = 0;
      lastHour = 0;
      lastCorrect = true;
      strikes = 0;
      releases = 0;
      mismatches = 0;
      leverLift = 0;
      leverEvents = 0;
      byHour = new Array<number>(12).fill(0);
    },
    get metrics(): Metrics {
      return {
        clockSeconds,
        clockRate,
        hurrying: seeking,
        hour: hourShown(clockSeconds),
        secondsIntoHour: clockSeconds % HOUR_SECONDS,
        minuteHandAngle: model.minuteAngle,
        hourHandAngle: model.hourAngle,
        handRatio: 1 / HOUR_PER_MINUTE,
        trainState: state,
        striking: state === "striking",
        strikeHour,
        currentBlows: state === "striking" ? strikeBlows : 0,
        blowsDue: notchAfter(position) - position,
        lastStrikeBlows: lastBlows,
        lastStrikeHour: lastHour,
        lastStrikeCorrect: lastCorrect,
        strikes,
        releases,
        mismatches,
        blowsTotal: blows,
        strikeCountByHour: byHour.slice(),
        countWheelPosition: position,
        countWheelAngle: (TAU * model.countPosition) / COUNT_STEPS,
        pinWheelAngle: model.pinWheelAngle,
        flyAngle: model.flyAngle,
        hammerAngle: HAMMER_LIFT * progress,
        leverLift,
        blowInterval: BLOW_INTERVAL,
        time,
      };
    },
    get criterion() {
      // Every hour the hands have reached is either struck, or being struck, and each strike gave exactly that hour's number.
      const accounted = strikes + (state === "striking" ? 1 : 0) === releases;
      return {
        met: mismatches === 0 && accounted,
        detail: `${strikes} of ${releases} hours struck, ${mismatches} wrong, last ${lastBlows} blows for hour ${lastHour}`,
      };
    },
  };
  return model;
}
