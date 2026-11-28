import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

/** Teeth of each of the two side gears (the ones fixed to the wheels' axles). */
export const SIDE_TEETH = 16;
/** Teeth of each of the two spider gears carried inside the cage. */
export const SPIDER_TEETH = 10;
/** Teeth of the ring gear bolted to the cage, and of the drive pinion that turns it. */
export const RING_TEETH = 41;
export const PINION_TEETH = 11;

/** Rotational inertia of one wheel and its axle, in kg m². */
const WHEEL_INERTIA = 0.5;
/** Viscous resistance of a free wheel, and the most a brake pedal adds to it, in N m s. */
const DRAG_FREE = 0.4;
const DRAG_BRAKE = 20;
/** The resistance of a locked brake. The wheel's speed is the solution of its own equation, which goes to zero as this grows. */
const DRAG_LOCKED = 1e9;
/** How fast the drive can change the cage's speed, in rad/s². */
const DRIVE_ACCEL = 8;
export const CARRIER_SPEED_DEFAULT = 4;
export const CARRIER_SPEED_MAX = 8;
/** Tolerances of the criterion: the mean of the wheel speeds against the cage speed, and the free wheel against twice the cage speed. */
export const MEAN_TOLERANCE = 1e-6;
export const HELD_TOLERANCE = 1e-3;
/** The cage must have run this fast, and one wheel been held this many steps, before the held-wheel claim is measured. */
const MEASURE_MIN_SPEED = 0.1;
const SETTLE_STEPS = 3;

const SIDE_PER_SPIDER = SPIDER_TEETH / SIDE_TEETH;

/**
 * An open differential: a cage turned by the drive carries two spider gears; each meshes with both side gears.
 * The side gears are the wheels. A spider that spins on its pin makes one wheel run faster than the cage and the other slower by
 * the same amount. What it spins at is decided by the load on each wheel.
 */
export interface DifferentialModel extends ExhibitModel {
  /** The cage speed the drive works towards, in rad/s. */
  targetSpeed: number;
  /** Brake pedal on each wheel, 0 (free) to 1 (pressed); `held` locks the wheel. */
  leftDrag: number;
  rightDrag: number;
  leftHeld: boolean;
  rightHeld: boolean;
  readonly carrierSpeed: number;
  readonly carrierAngle: number;
  /** Spin of the spider gears about their pin, relative to the cage. */
  readonly spiderAngle: number;
  readonly leftAngle: number;
  readonly rightAngle: number;
}

export function createModel(rng: RngStream): DifferentialModel {
  const angle0 = (): number => rng.range(0, Math.PI * 2);
  let carrierSpeed = 0;
  /** Side gear speed relative to the cage; the left wheel runs at cage + relative, the right at cage − relative. */
  let relative = 0;
  let carrierAngle = angle0();
  let spiderAngle = 0;
  let leftAngle = carrierAngle;
  let rightAngle = carrierAngle;
  let leftSpeed = 0;
  let rightSpeed = 0;
  let meanError = 0;
  let maxMeanError = 0;
  let heldSteps = 0;
  let freeRatio = 0;
  let maxHeldError = 0;

  const m: DifferentialModel = {
    targetSpeed: CARRIER_SPEED_DEFAULT,
    leftDrag: 0,
    rightDrag: 0,
    leftHeld: false,
    rightHeld: false,
    get carrierSpeed() {
      return carrierSpeed;
    },
    get carrierAngle() {
      return carrierAngle;
    },
    get spiderAngle() {
      return spiderAngle;
    },
    get leftAngle() {
      return leftAngle;
    },
    get rightAngle() {
      return rightAngle;
    },
    step(dt) {
      const bothHeld = m.leftHeld && m.rightHeld;
      const target = bothHeld ? 0 : m.targetSpeed;
      const change = Math.max(-DRIVE_ACCEL * dt, Math.min(DRIVE_ACCEL * dt, target - carrierSpeed));
      carrierSpeed = bothHeld ? 0 : carrierSpeed + change;
      // Each wheel obeys I dw/dt = T - k w with the same torque T on both (the spiders split it equally). Subtracting the two
      // equations leaves the equation for the relative speed; it is solved implicitly, so a locked brake is stable.
      const kLeft = m.leftHeld ? DRAG_LOCKED : DRAG_FREE + DRAG_BRAKE * m.leftDrag;
      const kRight = m.rightHeld ? DRAG_LOCKED : DRAG_FREE + DRAG_BRAKE * m.rightDrag;
      const half = dt / (2 * WHEEL_INERTIA);
      relative = (relative - half * (kLeft - kRight) * carrierSpeed) / (1 + half * (kLeft + kRight));
      // The spider's spin follows from the side gears' speed through the tooth counts.
      const spin = relative / SIDE_PER_SPIDER;
      const leftBefore = leftAngle;
      const rightBefore = rightAngle;
      const carrierBefore = carrierAngle;
      carrierAngle += carrierSpeed * dt;
      spiderAngle += spin * dt;
      leftAngle = carrierAngle + SIDE_PER_SPIDER * spiderAngle;
      rightAngle = carrierAngle - SIDE_PER_SPIDER * spiderAngle;
      leftSpeed = (leftAngle - leftBefore) / dt;
      rightSpeed = (rightAngle - rightBefore) / dt;
      meanError = Math.abs((leftSpeed + rightSpeed) / 2 - (carrierAngle - carrierBefore) / dt);
      maxMeanError = Math.max(maxMeanError, meanError);
      const oneHeld = m.leftHeld !== m.rightHeld;
      heldSteps = oneHeld ? heldSteps + 1 : 0;
      freeRatio = 0;
      if (heldSteps > SETTLE_STEPS && carrierSpeed > MEASURE_MIN_SPEED) {
        freeRatio = (m.leftHeld ? rightSpeed : leftSpeed) / carrierSpeed;
        maxHeldError = Math.max(maxHeldError, Math.abs(freeRatio - 2));
      }
    },
    reset() {
      carrierSpeed = 0;
      relative = 0;
      carrierAngle = angle0();
      spiderAngle = 0;
      leftAngle = carrierAngle;
      rightAngle = carrierAngle;
      leftSpeed = 0;
      rightSpeed = 0;
      meanError = 0;
      maxMeanError = 0;
      heldSteps = 0;
      freeRatio = 0;
      maxHeldError = 0;
      m.targetSpeed = CARRIER_SPEED_DEFAULT;
      m.leftDrag = 0;
      m.rightDrag = 0;
      m.leftHeld = false;
      m.rightHeld = false;
    },
    get metrics(): Metrics {
      return {
        carrierSpeed,
        targetSpeed: m.targetSpeed,
        leftSpeed,
        rightSpeed,
        meanOutputSpeed: (leftSpeed + rightSpeed) / 2,
        speedDifference: leftSpeed - rightSpeed,
        spiderSpeed: relative / SIDE_PER_SPIDER,
        carrierAngle,
        leftAngle,
        rightAngle,
        leftHeld: m.leftHeld,
        rightHeld: m.rightHeld,
        leftDrag: m.leftDrag,
        rightDrag: m.rightDrag,
        meanSpeedError: meanError,
        maxMeanSpeedError: maxMeanError,
        freeWheelRatio: freeRatio,
        maxHeldWheelError: maxHeldError,
      };
    },
    get criterion() {
      const met = maxMeanError <= MEAN_TOLERANCE && maxHeldError <= HELD_TOLERANCE;
      return {
        met,
        detail: `mean of wheels differs from cage by at most ${maxMeanError.toExponential(2)} rad/s (limit ${MEAN_TOLERANCE}); free wheel at ${freeRatio.toFixed(4)}x cage with the other held, worst error ${maxHeldError.toExponential(2)} (limit ${HELD_TOLERANCE})`,
      };
    },
  };
  return m;
}
