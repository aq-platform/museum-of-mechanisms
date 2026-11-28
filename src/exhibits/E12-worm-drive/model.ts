import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import { PRESSURE_ANGLE } from "../../lib/parts/involute";
import type { ExhibitModel } from "../types";

/** Teeth on the wheel. */
export const WHEEL_TEETH = 30;
export const STARTS_MIN = 1;
export const STARTS_MAX = 4;
/** Module of the wheel and axial pitch of the worm over π, in metres. */
export const MODULE = 0.02;
/** The worm's pitch diameter in modules (the diametral quotient): a slender worm with a small lead angle. */
export const WORM_QUOTIENT = 25;
/** Static friction between a bronze wheel and a steel worm, greased. */
export const FRICTION = 0.18;
/** The drive's two input sides: the worm turns, or the wheel is pushed. */
export const DRIVES = ["worm", "wheel"] as const;
export type Drive = (typeof DRIVES)[number];
export const INPUT_SPEED_DEFAULT = 8;
export const INPUT_TORQUE_DEFAULT = 2;
/** Relative tolerance on the measured reduction. */
const RATIO_TOLERANCE = 1e-6;
/** Wheel angle that counts as measured, so the ratio of two tiny angles is never read. */
const MIN_TRAVEL = 0.05;

/** Reduction of a worm drive: wheel teeth over worm starts. */
export function reduction(wheelTeeth: number, starts: number): number {
  return wheelTeeth / starts;
}

/** Lead angle of the worm thread at its pitch cylinder, in radians. */
export function leadAngle(starts: number, quotient: number = WORM_QUOTIENT): number {
  return Math.atan(starts / quotient);
}

/** Efficiency when the worm drives the wheel (normal pressure angle `phi`, friction `mu`). */
export function drivingEfficiency(lead: number, mu: number, phi: number = PRESSURE_ANGLE): number {
  return (Math.cos(phi) - mu * Math.tan(lead)) / (Math.cos(phi) + mu / Math.tan(lead));
}

/** Efficiency when the wheel tries to drive the worm. At zero or below the drive cannot be back-driven: it locks. */
export function backdrivingEfficiency(lead: number, mu: number, phi: number = PRESSURE_ANGLE): number {
  return (Math.cos(phi) - mu / Math.tan(lead)) / (Math.cos(phi) + mu * Math.tan(lead));
}

export interface WormDriveModel extends ExhibitModel {
  drive: Drive;
  /** Rad/s of the worm in worm drive; in wheel drive the wheel is pushed at the speed the worm would have given it. */
  inputSpeed: number;
  /** N·m on whichever shaft is driven. */
  inputTorque: number;
  readonly starts: number;
  /** Changes the number of thread starts. The shaft angles stay where they are; the ratio measurement restarts. */
  setStarts(starts: number): void;
  readonly wormAngle: number;
  readonly wheelAngle: number;
  /** Wheel teeth that have gone past the worm, counted in both directions of the push, locked or not. */
  readonly teethPushed: number;
}

export function createModel(rng: RngStream): WormDriveModel {
  const angle0 = (): number => rng.range(0, 2 * Math.PI);
  let starts = 1;
  let wormAngle = angle0();
  /** The wheel's angle: it turns against the worm's, thread by thread, so a thread always meets a tooth space. */
  let wheelAngle = -wormAngle / WHEEL_TEETH;
  /** Measurement since the last change of starts. */
  let wormTravel = 0;
  let wheelTravel = 0;
  /** Wheel angle pushed while the wheel was the input, and the worm angle that moved meanwhile. */
  let pushed = 0;
  let wormMovedByWheel = 0;

  const m: WormDriveModel = {
    drive: "worm",
    inputSpeed: INPUT_SPEED_DEFAULT,
    inputTorque: INPUT_TORQUE_DEFAULT,
    get starts() {
      return starts;
    },
    setStarts(n) {
      starts = Math.min(STARTS_MAX, Math.max(STARTS_MIN, Math.round(n)));
      // A new thread meets the wheel in a tooth space again: move the wheel to the nearest such angle.
      const meshed = (-wormAngle * starts) / WHEEL_TEETH;
      const pitch = (2 * Math.PI) / WHEEL_TEETH;
      wheelAngle = meshed + Math.round((wheelAngle - meshed) / pitch) * pitch;
      wormTravel = 0;
      wheelTravel = 0;
      pushed = 0;
      wormMovedByWheel = 0;
    },
    get wormAngle() {
      return wormAngle;
    },
    get wheelAngle() {
      return wheelAngle;
    },
    get teethPushed() {
      return (Math.abs(pushed) / (2 * Math.PI)) * WHEEL_TEETH;
    },
    step(dt) {
      const ratio = reduction(WHEEL_TEETH, starts);
      if (m.drive === "worm") {
        const dWorm = m.inputSpeed * dt;
        const dWheel = -dWorm / ratio;
        wormAngle += dWorm;
        wheelAngle += dWheel;
        wormTravel += dWorm;
        wheelTravel -= dWheel;
        return;
      }
      // The wheel is pushed. The worm turns only if the thread's friction lets the wheel back-drive it.
      const attempted = (-m.inputSpeed / ratio) * dt;
      pushed -= attempted;
      if (backdrivingEfficiency(leadAngle(starts), FRICTION) > 0) {
        wheelAngle += attempted;
        const dWorm = -attempted * ratio;
        wormAngle += dWorm;
        wormMovedByWheel += Math.abs(dWorm);
      }
    },
    reset() {
      starts = 1;
      wormAngle = angle0();
      wheelAngle = -wormAngle / WHEEL_TEETH;
      wormTravel = 0;
      wheelTravel = 0;
      pushed = 0;
      wormMovedByWheel = 0;
      m.drive = "worm";
      m.inputSpeed = INPUT_SPEED_DEFAULT;
      m.inputTorque = INPUT_TORQUE_DEFAULT;
    },
    get metrics(): Metrics {
      const ratio = reduction(WHEEL_TEETH, starts);
      const lead = leadAngle(starts);
      const forward = drivingEfficiency(lead, FRICTION);
      const back = backdrivingEfficiency(lead, FRICTION);
      const wormDriven = m.drive === "worm";
      return {
        wheelTeeth: WHEEL_TEETH,
        starts,
        reduction: ratio,
        measuredReduction: wheelTravel > MIN_TRAVEL ? wormTravel / wheelTravel : ratio,
        driveSide: m.drive,
        wormSpeed: wormDriven ? m.inputSpeed : 0,
        wheelSpeed: wormDriven ? m.inputSpeed / ratio : 0,
        outputSpeed: wormDriven ? m.inputSpeed / ratio : 0,
        inputTorque: m.inputTorque,
        outputTorque: wormDriven ? m.inputTorque * ratio * forward : 0,
        holdingTorque: wormDriven ? 0 : m.inputTorque,
        leadAngle: lead,
        friction: FRICTION,
        efficiency: forward,
        backdrivingEfficiency: back,
        selfLocking: back <= 0,
        wormAngle,
        wheelAngle,
        wheelTurned: wheelTravel,
        wormTurned: wormTravel,
        wheelPushed: pushed,
        wormMovedByWheel,
        teethPushed: m.teethPushed,
      };
    },
    get criterion() {
      const ratio = reduction(WHEEL_TEETH, starts);
      const measured = wheelTravel > MIN_TRAVEL ? wormTravel / wheelTravel : ratio;
      const ratioOk = Math.abs(measured - ratio) <= RATIO_TOLERANCE * ratio;
      const locked = backdrivingEfficiency(leadAngle(starts), FRICTION) <= 0 && wormMovedByWheel === 0;
      return { met: ratioOk && locked, detail: `reduction ${measured.toFixed(4)} vs ${WHEEL_TEETH}/${starts} = ${ratio.toFixed(4)}; worm moved by the wheel ${wormMovedByWheel.toFixed(6)} rad` };
    },
  };
  return m;
}
