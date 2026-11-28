import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import { speedRatio } from "../../lib/parts/involute";
import type { GearSpec } from "../../lib/parts/involute";
import type { ExhibitModel } from "../types";

const TAU = 2 * Math.PI;

/** Module of the going train, in metres. Meshing gears share it. */
export const TRAIN_MODULE = 0.008;
/** Module of the cannon pinion and stud wheel pair; the stud pinion and hour wheel pair use `HOUR_MODULE`. */
export const MINUTE_MODULE = 0.01;
/** Chosen so that both motion-work pairs have the same centre distance: 20 × 0.01 = 25 × 0.008. */
export const HOUR_MODULE = 0.008;

const spec = (teeth: number, module: number): GearSpec => ({ teeth, module });

/** Every toothed wheel of the clock. The hand ratios are computed from these counts and nothing else. */
export const WHEELS = {
  /** Escape wheel on the seconds arbor: one tooth is released each beat. */
  escape: spec(60, TRAIN_MODULE),
  /** Pinion of the seconds arbor, meshing with the third wheel. */
  fourthPinion: spec(12, TRAIN_MODULE),
  thirdWheel: spec(90, TRAIN_MODULE),
  /** Pinion of the third arbor, meshing with the centre wheel. */
  thirdPinion: spec(12, TRAIN_MODULE),
  /** Turns once an hour, carrying the minute hand. */
  centreWheel: spec(96, TRAIN_MODULE),
  /** Cannon pinion on the centre arbor. */
  cannonPinion: spec(10, MINUTE_MODULE),
  studWheel: spec(30, MINUTE_MODULE),
  studPinion: spec(10, HOUR_MODULE),
  /** Turns once in twelve hours, carrying the hour hand. */
  hourWheel: spec(40, HOUR_MODULE),
} as const;

/** The clock is found set to 10:09:36, the classic dial pose, measured in seconds after 12:00:00. */
export const START_SECONDS = 10 * 3600 + 9 * 60 + 36;
/** The escapement releases one tooth per beat of one second. */
export const BEAT_SECONDS = 1;
/** Fraction of a beat in which the escape wheel advances; it rests for the remainder. */
export const DROP_FRACTION = 0.25;

export const RATE_DEFAULT = 60;
export const RATE_MIN = 1;
export const RATE_MAX = 600;

export interface HandAngles {
  /** Radians clockwise from 12, unwrapped, counted from 12:00:00. */
  seconds: number;
  minute: number;
  hour: number;
}

/** Rotation of every arbor, clockwise positive, from the rotation of the seconds arbor alone. */
export interface TrainAngles extends HandAngles {
  third: number;
  stud: number;
}

/** Tooth counts as ratios: seconds arbor to minute arbor, and minute arbor to hour wheel. */
export const TOOTH_RATIOS = {
  secondsPerMinute: (WHEELS.centreWheel.teeth / WHEELS.thirdPinion.teeth) * (WHEELS.thirdWheel.teeth / WHEELS.fourthPinion.teeth),
  minutesPerHour: (WHEELS.studWheel.teeth / WHEELS.cannonPinion.teeth) * (WHEELS.hourWheel.teeth / WHEELS.studPinion.teeth),
} as const;

/**
 * Angles of all arbors given the seconds arbor, passing the motion through each mesh with the speed ratio of its two gears.
 * Directions come out of the meshes: the pair signs cancel, so every hand turns clockwise.
 */
export function trainFrom(secondsAngle: number): TrainAngles {
  const third = secondsAngle * speedRatio(WHEELS.fourthPinion, WHEELS.thirdWheel);
  const minute = third * speedRatio(WHEELS.thirdPinion, WHEELS.centreWheel);
  const stud = minute * speedRatio(WHEELS.cannonPinion, WHEELS.studWheel);
  const hour = stud * speedRatio(WHEELS.studPinion, WHEELS.hourWheel);
  return { seconds: secondsAngle, third, minute, stud, hour };
}

const smooth = (x: number): number => x * x * (3 - 2 * x);

export interface GoingTrainModel extends ExhibitModel {
  /** Clock seconds that pass per simulated second. */
  clockRate: number;
  /** Beats of the escapement since the clock was set. */
  readonly beats: number;
  /** Progress of the escape wheel through the current beat: 0 at the start of the drop, 1 once it has dropped. */
  readonly drop: number;
  /** Seconds after 12:00:00 by the beats counted so far. */
  readonly clockSeconds: number;
  readonly angles: Readonly<TrainAngles>;
}

export function createModel(_rng: RngStream): GoingTrainModel {
  let rate = RATE_DEFAULT;
  let elapsed = 0;
  let beats = 0;
  let drop = 1;
  let angles = trainFrom((TAU * START_SECONDS) / WHEELS.escape.teeth);

  /** The escape wheel is the only thing that moves by itself: one tooth per beat. Every other wheel follows through the train. */
  function update(): void {
    // Summing 1/120 s steps drifts by a few parts in 10^13; the nudge keeps a beat from arriving one step late.
    const t = elapsed / BEAT_SECONDS + 1e-9;
    beats = Math.floor(t);
    const into = t - beats;
    drop = into >= DROP_FRACTION ? 1 : smooth(into / DROP_FRACTION);
    const teethPassed = START_SECONDS / BEAT_SECONDS + beats + drop;
    angles = trainFrom((TAU * teethPassed) / WHEELS.escape.teeth);
  }

  const model: GoingTrainModel = {
    get clockRate() {
      return rate;
    },
    set clockRate(value: number) {
      rate = Math.min(RATE_MAX, Math.max(RATE_MIN, value));
    },
    get beats() {
      return beats;
    },
    get drop() {
      return drop;
    },
    get clockSeconds() {
      return START_SECONDS + beats * BEAT_SECONDS;
    },
    get angles() {
      return angles;
    },
    step(dt) {
      elapsed += dt * rate;
      update();
    },
    reset() {
      rate = RATE_DEFAULT;
      elapsed = 0;
      update();
    },
    get metrics(): Metrics {
      const secondsPerMinute = angles.seconds / angles.minute;
      const minutesPerHour = angles.minute / angles.hour;
      return {
        beats,
        clockSeconds: START_SECONDS + beats * BEAT_SECONDS,
        clockRate: rate,
        secondsAngle: angles.seconds,
        minuteAngle: angles.minute,
        hourAngle: angles.hour,
        secondsPerMinute,
        minutesPerHour,
        secondsPerMinuteFromTeeth: TOOTH_RATIOS.secondsPerMinute,
        minutesPerHourFromTeeth: TOOTH_RATIOS.minutesPerHour,
        escapeTeeth: WHEELS.escape.teeth,
        fourthPinionTeeth: WHEELS.fourthPinion.teeth,
        thirdWheelTeeth: WHEELS.thirdWheel.teeth,
        thirdPinionTeeth: WHEELS.thirdPinion.teeth,
        centreWheelTeeth: WHEELS.centreWheel.teeth,
        cannonPinionTeeth: WHEELS.cannonPinion.teeth,
        studWheelTeeth: WHEELS.studWheel.teeth,
        studPinionTeeth: WHEELS.studPinion.teeth,
        hourWheelTeeth: WHEELS.hourWheel.teeth,
      };
    },
    get criterion() {
      const secondsPerMinute = angles.seconds / angles.minute;
      const minutesPerHour = angles.minute / angles.hour;
      const met =
        TOOTH_RATIOS.secondsPerMinute === 60 &&
        TOOTH_RATIOS.minutesPerHour === 12 &&
        Math.abs(secondsPerMinute - 60) < 1e-9 &&
        Math.abs(minutesPerHour - 12) < 1e-9;
      return { met, detail: `seconds:minute ${secondsPerMinute.toFixed(9)} (teeth ${TOOTH_RATIOS.secondsPerMinute}), minute:hour ${minutesPerHour.toFixed(9)} (teeth ${TOOTH_RATIOS.minutesPerHour})` };
    },
  };
  return model;
}
