import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

/** Teeth on the crown wheel; a verge clock wants an odd number so the two pallets take alternate teeth. */
export const CROWN_TEETH = 13;
export const WEIGHT_MASS = 0.15;
export const BAR_INERTIA = 0.002;
export const RADIUS_MIN = 0.05;
export const RADIUS_MAX = 0.3;
export const RADIUS_DEFAULT = 0.15;
export const TORQUE_MIN = 0.1;
export const TORQUE_MAX = 0.4;
export const TORQUE_DEFAULT = 0.2;

/** Half the angle through which a pallet pushes the foliot, in radians. */
const DRIVE_HALF_ARC = 0.15;
/** The opposing pallet brakes the foliot with this fraction of the crown wheel torque. */
const BRAKE_RATIO = 1;
/** Quadratic air drag on the foliot, in N m s^2. */
const DRAG = 0.004;
const SUBSTEPS = 4;
const WINDOW = 8;
const SETTLE_BEATS = 12;

export interface VergeModel extends ExhibitModel {
  weightRadius: number;
  driveTorque: number;
  /** Beats per second measured over the last beats. */
  readonly beatRate: number;
  readonly foliotAngle: number;
  readonly wheelAngle: number;
  /** +1 while the upper pallet last caught a tooth, -1 for the lower, 0 before the first beat. */
  readonly pallet: number;
  readonly ticks: number;
}

/**
 * A verge escapement. The crown wheel's torque pushes the foliot through the arc around its rest position (the engaged
 * pallet drives); past it the opposite pallet catches a tooth on the far side of the wheel and the same torque brakes the
 * foliot and sends it back. Every catch is one beat and hands the wheel on by half a tooth. The foliot's inertia is the
 * bar plus two weights at radius r, I = I0 + 2 m r^2, so moving the weights outward slows the beat.
 */
export function createModel(rng: RngStream): VergeModel {
  let theta = 0;
  let omega = 0;
  let ticks = 0;
  let pallet = 0;
  let lastTickTime = 0;
  let clock = 0;
  let sinceChange = 0;
  let amplitude = 0;
  let peak = 0;
  let alternates = true;
  let intervals: number[] = [];
  const settled = new Map<string, { radius: number; torque: number; rate: number }>();

  const start = (): void => {
    theta = 0;
    omega = rng.range(0.4, 0.6);
    ticks = 0;
    pallet = 0;
    lastTickTime = 0;
    clock = 0;
    sinceChange = 0;
    amplitude = 0;
    peak = 0;
    alternates = true;
    intervals = [];
    settled.clear();
  };
  start();

  const inertia = (): number => BAR_INERTIA + 2 * WEIGHT_MASS * m.weightRadius * m.weightRadius;
  const rate = (): number => {
    if (intervals.length === 0) return 0;
    let sum = 0;
    for (const v of intervals) sum += v;
    return intervals.length / sum;
  };
  const forget = (): void => {
    intervals = [];
    sinceChange = 0;
  };

  const m: VergeModel = {
    weightRadius: RADIUS_DEFAULT,
    driveTorque: TORQUE_DEFAULT,
    get beatRate() {
      return rate();
    },
    get foliotAngle() {
      return theta;
    },
    get wheelAngle() {
      return (ticks * Math.PI) / CROWN_TEETH;
    },
    get pallet() {
      return pallet;
    },
    get ticks() {
      return ticks;
    },
    step(dt) {
      if (m.weightRadius !== lastRadius || m.driveTorque !== lastTorque) {
        lastRadius = m.weightRadius;
        lastTorque = m.driveTorque;
        forget();
      }
      const h = dt / SUBSTEPS;
      const inv = 1 / inertia();
      for (let i = 0; i < SUBSTEPS; i++) {
        const inDrive = Math.abs(theta) < DRIVE_HALF_ARC;
        const crown = inDrive ? m.driveTorque * Math.sign(omega || theta || 1) : -m.driveTorque * BRAKE_RATIO * Math.sign(theta);
        const wBefore = omega;
        omega += (crown - DRAG * omega * Math.abs(omega)) * inv * h;
        const before = theta;
        theta += omega * h;
        clock += h;
        const side = Math.sign(theta);
        if (Math.abs(before) < DRIVE_HALF_ARC && Math.abs(theta) >= DRIVE_HALF_ARC) {
          // The far pallet catches a tooth: one beat.
          if (side === pallet) alternates = false;
          pallet = side;
          ticks++;
          if (ticks > 1) {
            intervals.push(clock - lastTickTime);
            if (intervals.length > WINDOW) intervals.shift();
          }
          lastTickTime = clock;
          sinceChange++;
          if (sinceChange >= SETTLE_BEATS && intervals.length === WINDOW) {
            settled.set(`${m.weightRadius.toFixed(4)}|${m.driveTorque.toFixed(4)}`, { radius: m.weightRadius, torque: m.driveTorque, rate: rate() });
          }
        }
        if (Math.abs(theta) > peak) peak = Math.abs(theta);
        if (wBefore * omega < 0) {
          amplitude = peak;
          peak = 0;
        }
      }
    },
    reset() {
      start();
      m.weightRadius = RADIUS_DEFAULT;
      m.driveTorque = TORQUE_DEFAULT;
      lastRadius = RADIUS_DEFAULT;
      lastTorque = TORQUE_DEFAULT;
    },
    get metrics(): Metrics {
      const r = rate();
      return {
        beatRate: r,
        beatPeriod: r > 0 ? 1 / r : 0,
        weightRadius: m.weightRadius,
        driveTorque: m.driveTorque,
        foliotInertia: inertia(),
        foliotAngle: theta,
        foliotSpeed: omega,
        amplitude,
        wheelAngle: m.wheelAngle,
        pallet,
        ticks,
        alternates,
      };
    },
    get criterion() {
      // Every settled measurement made with the same torque: weights further out must give a slower beat.
      const all = [...settled.values()];
      let ordered = true;
      for (const a of all) {
        for (const b of all) {
          if (a.torque === b.torque && a.radius < b.radius && a.rate <= b.rate) ordered = false;
        }
      }
      const met = alternates && ordered;
      return { met, detail: `${ticks} beats, alternating ${alternates}, ${all.length} settled settings, ordered ${ordered}, rate ${rate().toFixed(3)} per s` };
    },
  };
  let lastRadius = RADIUS_DEFAULT;
  let lastTorque = TORQUE_DEFAULT;
  return m;
}
