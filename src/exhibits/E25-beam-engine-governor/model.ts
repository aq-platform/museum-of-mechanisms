import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

const G = 9.81;
/** Arm length of the governor, m. */
export const ARM = 0.25;
/** Governor spindle turns this many times per engine revolution (belt drive). */
export const SPINDLE_RATIO = 3;
/** Flywheel inertia, kg m². */
const INERTIA = 150;
/** Steam torque at a fully open throttle, N m. */
const STEAM_TORQUE = 120;
/** Bearing and air friction, N m per rad/s. */
const FRICTION = 4;
/** Throttle opening per metre the governor sleeve rises above its reference height. */
const LINKAGE_GAIN = 40;
/** Damping of the swinging balls, 1/s. */
const BALL_DAMPING = 12;
const BALL_MIN = 0.08;
const BALL_MAX = 1.45;
/** Beam half length and crank radius, m. */
const BEAM_HALF = 0.5;
const CRANK = 0.12;
/** Share of the set point that counts as settled. */
export const BAND = 0.05;

export const DEFAULTS = { setPoint: 3, load: 40, heavy: false } as const;
/** Extra torque while the heavy load is on, N m. */
export const HEAVY_EXTRA = 20;

export interface GovernorModel extends ExhibitModel {
  /** Desired engine speed, rad/s. */
  setPoint: number;
  /** Base load torque, N m. */
  load: number;
  /** Extra load switched on and off by the visitor. */
  heavy: boolean;
  readonly speed: number;
  readonly crankAngle: number;
  readonly spindleAngle: number;
  readonly beamAngle: number;
  readonly ballAngle: number;
  readonly throttle: number;
  readonly strokes: number;
}

export function createModel(rng: RngStream): GovernorModel {
  let setPoint: number = DEFAULTS.setPoint;
  let load: number = DEFAULTS.load;
  let heavy: boolean = DEFAULTS.heavy;
  let omega = 0;
  let crank = 0;
  let spindle = 0;
  let ball = 0;
  let ballRate = 0;
  let clock = 0;
  let changeAt = 0;
  let lastOutside = 0;
  let peak = 0;
  let lastLoad = 0;

  const totalLoad = (): number => load + (heavy ? HEAVY_EXTRA : 0);
  const reference = (): number => G / (SPINDLE_RATIO * setPoint) ** 2;
  const throttleOf = (): number => Math.min(1, Math.max(0, 0.5 + LINKAGE_GAIN * (ARM * Math.cos(ball) - reference())));
  const equilibriumBall = (w: number): number => {
    const c = G / (ARM * (SPINDLE_RATIO * w) ** 2);
    return Math.min(BALL_MAX, Math.max(BALL_MIN, Math.acos(Math.min(1, c))));
  };
  const error = (): number => (omega - setPoint) / setPoint;

  const start = (): void => {
    setPoint = DEFAULTS.setPoint;
    load = DEFAULTS.load;
    heavy = DEFAULTS.heavy;
    omega = setPoint;
    crank = rng.range(0, 2 * Math.PI);
    spindle = 0;
    ball = equilibriumBall(omega);
    ballRate = 0;
    clock = 0;
    changeAt = 0;
    lastOutside = 0;
    peak = 0;
    lastLoad = totalLoad();
  };

  const m: GovernorModel = {
    get setPoint() {
      return setPoint;
    },
    set setPoint(v: number) {
      setPoint = v;
    },
    get load() {
      return load;
    },
    set load(v: number) {
      load = v;
    },
    get heavy() {
      return heavy;
    },
    set heavy(v: boolean) {
      heavy = v;
    },
    get speed() {
      return omega;
    },
    get crankAngle() {
      return crank;
    },
    get spindleAngle() {
      return spindle;
    },
    get beamAngle() {
      return (CRANK / BEAM_HALF) * Math.sin(crank);
    },
    get ballAngle() {
      return ball;
    },
    get throttle() {
      return throttleOf();
    },
    get strokes() {
      return Math.floor(crank / Math.PI);
    },
    step(dt) {
      clock += dt;
      if (totalLoad() !== lastLoad) {
        lastLoad = totalLoad();
        changeAt = clock;
        lastOutside = clock;
        peak = 0;
      }
      const wg = SPINDLE_RATIO * omega;
      const accel = wg * wg * Math.sin(ball) * Math.cos(ball) - (G / ARM) * Math.sin(ball) - BALL_DAMPING * ballRate;
      ballRate += accel * dt;
      ball += ballRate * dt;
      if (ball < BALL_MIN || ball > BALL_MAX) {
        ball = Math.min(BALL_MAX, Math.max(BALL_MIN, ball));
        ballRate = 0;
      }
      const torque = STEAM_TORQUE * throttleOf() - FRICTION * omega - totalLoad();
      omega = Math.max(0, omega + (torque / INERTIA) * dt);
      crank += omega * dt;
      spindle += wg * dt;
      const dev = Math.abs(error());
      if (dev > BAND) lastOutside = clock;
      if (clock - changeAt > 0 && dev > peak) peak = dev;
    },
    reset() {
      start();
    },
    get metrics(): Metrics {
      return {
        speed: omega,
        setPoint,
        speedError: error(),
        ballAngle: ball,
        sleeveHeight: ARM * Math.cos(ball),
        throttle: throttleOf(),
        load: totalLoad(),
        sinceLoadChange: clock - changeAt,
        settleTime: lastOutside - changeAt,
        peakError: peak,
        settled: Math.abs(error()) <= BAND,
        crankAngle: crank,
        strokes: Math.floor(crank / Math.PI),
      };
    },
    get criterion() {
      const e = error();
      return { met: Math.abs(e) <= BAND, detail: `speed ${omega.toFixed(3)} rad/s vs set point ${setPoint.toFixed(3)} (${(e * 100).toFixed(2)}%), throttle ${throttleOf().toFixed(2)}` };
    },
  };
  start();
  return m;
}
