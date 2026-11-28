import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

export const GRAVITIES = { earth: 9.80665, moon: 1.62, mars: 3.71 } as const;
export type Body = keyof typeof GRAVITIES;
export const BODIES: readonly Body[] = ["earth", "moon", "mars"];

export const TEETH = 30;
export const TOOTH_PITCH = (2 * Math.PI) / TEETH;
export const LENGTH_DEFAULT = 1;
export const LENGTH_MIN = 0.2;
export const LENGTH_MAX = 1.2;
/** The period may differ from 2π√(L/g) by this fraction (criterion). */
export const PERIOD_TOLERANCE = 0.01;

/** Sub-steps of the integrator inside one framework step. */
const SUBSTEPS = 4;
/** Friction of the pivot, per second. */
const DAMPING = 0.04;
/** The escapement tops the swing up to this fraction of its amplitude at each beat. */
const IMPULSE_FRACTION = 0.25;
/** How quickly the escape wheel settles on the tooth the anchor has released, per second. */
const WHEEL_RATE = 40;

export interface EscapementModel extends ExhibitModel {
  length: number;
  body: Body;
  /** Pendulum angle from the vertical, rad. */
  readonly angle: number;
  /** Escape wheel angle, rad. Advances half a tooth pitch at each beat. */
  readonly wheelAngle: number;
  /** Beats so far: one at each pass of the pendulum through the vertical. */
  readonly beats: number;
  readonly gravity: number;
  readonly theoreticalPeriod: number;
}

export function createModel(rng: RngStream): EscapementModel {
  let length = LENGTH_DEFAULT;
  let body: Body = "earth";
  let amplitude = 0;
  let theta = 0;
  let omega = 0;
  let beats = 0;
  let wheel = 0;
  let time = 0;
  /** Time and beat count at the last rising pass through the vertical. */
  let lastRise: { time: number; beats: number } | null = null;
  let period = 0;
  let teethPerPeriod = 0;

  const g = (): number => GRAVITIES[body];
  const theoretical = (): number => 2 * Math.PI * Math.sqrt(length / g());
  /** Angular speed at the vertical for a swing of the given amplitude. */
  const speedAtBottom = (a: number): number => 2 * Math.sqrt(g() / length) * Math.sin(a / 2);

  const accel = (th: number, om: number): number => -(g() / length) * Math.sin(th) - DAMPING * om;

  const rk4 = (h: number): void => {
    const k1t = omega;
    const k1o = accel(theta, omega);
    const k2t = omega + 0.5 * h * k1o;
    const k2o = accel(theta + 0.5 * h * k1t, k2t);
    const k3t = omega + 0.5 * h * k2o;
    const k3o = accel(theta + 0.5 * h * k2t, k3t);
    const k4t = omega + h * k3o;
    const k4o = accel(theta + h * k3t, k4t);
    theta += (h / 6) * (k1t + 2 * k2t + 2 * k3t + k4t);
    omega += (h / 6) * (k1o + 2 * k2o + 2 * k3o + k4o);
  };

  const forgetPeriod = (): void => {
    lastRise = null;
    period = 0;
    teethPerPeriod = 0;
  };

  const restart = (): void => {
    amplitude = rng.range(0.12, 0.18);
    theta = amplitude;
    omega = 0;
    beats = 0;
    wheel = 0;
    time = 0;
    forgetPeriod();
  };
  restart();

  const m: EscapementModel = {
    get length() {
      return length;
    },
    set length(value: number) {
      const next = Math.min(LENGTH_MAX, Math.max(LENGTH_MIN, value));
      if (next === length) return;
      length = next;
      forgetPeriod();
    },
    get body() {
      return body;
    },
    set body(value: Body) {
      if (value === body) return;
      body = value;
      forgetPeriod();
    },
    get angle() {
      return theta;
    },
    get wheelAngle() {
      return wheel;
    },
    get beats() {
      return beats;
    },
    get gravity() {
      return g();
    },
    get theoreticalPeriod() {
      return theoretical();
    },
    step(dt) {
      const before = theta;
      const h = dt / SUBSTEPS;
      for (let i = 0; i < SUBSTEPS; i++) rk4(h);
      time += dt;
      const rising = before < 0 && theta >= 0;
      if (rising || (before > 0 && theta <= 0)) {
        // The pendulum passed the vertical: the anchor lets one tooth edge slip by.
        const crossed = time - dt * (theta / (theta - before));
        beats += 1;
        const target = speedAtBottom(amplitude);
        const speed = Math.min(target, Math.abs(omega) + IMPULSE_FRACTION * target);
        omega = Math.sign(omega) * speed;
        if (rising) {
          if (lastRise !== null) {
            period = crossed - lastRise.time;
            teethPerPeriod = (beats - lastRise.beats) / 2;
          }
          lastRise = { time: crossed, beats };
        }
      }
      // Each beat moves the wheel half a tooth pitch: one tooth per full period.
      const goal = (beats * TOOTH_PITCH) / 2;
      wheel += (goal - wheel) * Math.min(1, WHEEL_RATE * dt);
    },
    reset() {
      length = LENGTH_DEFAULT;
      body = "earth";
      restart();
    },
    get metrics(): Metrics {
      const t0 = theoretical();
      return {
        length,
        gravity: g(),
        angle: theta,
        wheelAngle: wheel,
        beats,
        period,
        theoreticalPeriod: t0,
        periodError: period > 0 ? period / t0 - 1 : 0,
        teethAdvanced: Math.floor(beats / 2),
        teethPerPeriod,
      };
    },
    get criterion() {
      const t0 = theoretical();
      const measured = period > 0;
      const error = measured ? period / t0 - 1 : 0;
      const met = measured && Math.abs(error) <= PERIOD_TOLERANCE && teethPerPeriod === 1;
      return { met, detail: `period ${period.toFixed(4)} s vs ${t0.toFixed(4)} s, ${teethPerPeriod} teeth per period` };
    },
  };
  return m;
}
