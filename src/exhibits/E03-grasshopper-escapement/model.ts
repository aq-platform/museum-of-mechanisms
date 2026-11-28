import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../../exhibits/types";

/** Standard gravity, m/s². */
export const GRAVITY = 9.80665;
/** Teeth on the escape wheel and the angle between neighbouring teeth, rad. */
export const TEETH = 15;
export const PITCH = (2 * Math.PI) / TEETH;
/** The wheel advances half a pitch per release: the two pallets alternate. */
export const DROP = PITCH / 2;
/** Pendulum angle beyond which a pallet starts to lift off the tooth, rad. */
export const LIFT_START = 0.03;
/** Extra angle the pendulum must travel before the wheel is let go, so the pallet has cleared the tooth, rad. */
export const CLEARANCE_ANGLE = 0.005;
/** Distance from the pallet's flexure pivot to its tip, m. */
export const PALLET_LEVER = 0.12;
/** Length of the pallet face along the wheel, as wheel angle, rad. */
export const FACE_ANGLE = 0.08;

const BOB_MASS = 1;
const WHEEL_INERTIA = 0.002;
/** Share of the wheel's drop work that reaches the pendulum as an impulse. */
const IMPULSE_SHARE = 0.5;

export const LENGTH_RANGE: { min: number; max: number; default: number } = { min: 0.25, max: 1, default: 0.5 };
export const TORQUE_RANGE: { min: number; max: number; default: number } = { min: 0.02, max: 0.08, default: 0.04 };
export const DRAG_RANGE: { min: number; max: number; default: number } = { min: 0.02, max: 0.05, default: 0.03 };

export type Pallet = "entry" | "exit";

/** Pendulum side on which each pallet lifts: the entry pallet to the right, the exit pallet to the left. */
const SIDE: Record<Pallet, 1 | -1> = { entry: 1, exit: -1 };
const palletOf = (lock: number): Pallet => (lock % 2 === 0 ? "entry" : "exit");
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export interface EscapementModel extends ExhibitModel {
  /** Pendulum length, m. */
  length: number;
  /** Torque of the drive weight on the escape wheel, N·m. */
  driveTorque: number;
  /** Air drag on the pendulum, 1/s. */
  drag: number;
  readonly pendulumAngle: number;
  readonly wheelAngle: number;
  /** Radians the pallet is lifted off the wheel (zero while resting on it). */
  lift(pallet: Pallet): number;
  /** How many times each pallet has caught a tooth. */
  engagements(pallet: Pallet): number;
}

export function createModel(rng: RngStream): EscapementModel {
  const phase0 = (): number => -(0.1 + rng.range(0, 0.02));
  let length = LENGTH_RANGE.default;
  let driveTorque = TORQUE_RANGE.default;
  let drag = DRAG_RANGE.default;

  let time = 0;
  let theta = phase0();
  let omega = 0;
  let amplitude = 0;
  let peak = 0;
  let period = 0;
  let lastCrossing = -1;

  // Wheel: `lock` counts lock positions passed; position `lock` is held by palletOf(lock).
  let phi = 0;
  let wheelSpeed = 0;
  let lock = 0;
  let running = false;
  let runStart = 0;
  let departureChecked = false;
  let inZone = false;
  let zoneOpen = false;
  let engaged = { entry: 0, exit: 0 };
  let released = { entry: 0, exit: 0 };
  let slideEvents = 0;
  let freeRunEvents = 0;
  let maxRunAngle = 0;
  let minReleaseClearance = Infinity;

  const liftOf = (p: Pallet): number => Math.max(0, SIDE[p] * theta - LIFT_START);
  const isDown = (p: Pallet): boolean => liftOf(p) <= 0;

  function stepPendulum(dt: number): void {
    const w2 = GRAVITY / length;
    omega += (-w2 * theta - 2 * drag * omega) * dt;
    const before = theta;
    theta += omega * dt;
    peak = Math.max(peak, Math.abs(theta));
    if (before < 0 && theta >= 0) {
      if (lastCrossing >= 0) period = time - lastCrossing;
      lastCrossing = time;
      amplitude = peak;
      peak = 0;
    }
  }

  /** The caught wheel hands its drop work to the pendulum as an impulse along its motion. */
  function kick(): void {
    const inertia = BOB_MASS * length * length;
    const gain = (2 * IMPULSE_SHARE * driveTorque * DROP) / inertia;
    const dir = omega !== 0 ? Math.sign(omega) : -Math.sign(theta) || 1;
    omega = dir * Math.sqrt(omega * omega + gain);
  }

  function stepWheel(dt: number): void {
    if (!running) {
      const held = palletOf(lock);
      if (SIDE[held] * theta >= LIFT_START + CLEARANCE_ANGLE) {
        released[held]++;
        minReleaseClearance = Math.min(minReleaseClearance, (SIDE[held] * theta - LIFT_START) * PALLET_LEVER);
        running = true;
        runStart = phi;
        departureChecked = false;
        inZone = false;
        zoneOpen = false;
      }
      return;
    }
    wheelSpeed += (driveTorque / WHEEL_INERTIA) * dt;
    phi += wheelSpeed * dt;

    const leaving = palletOf(lock);
    if (!departureChecked) {
      // The released pallet must stay clear until the tooth has left its face, or it would drag on the tooth.
      if (phi - runStart >= FACE_ANGLE) departureChecked = true;
      else if (isDown(leaving)) {
        slideEvents++;
        departureChecked = true;
      }
    }

    const target = (lock + 1) * DROP;
    const catching = palletOf(lock + 1);
    if (!inZone && phi >= target - FACE_ANGLE) {
      inZone = true;
      zoneOpen = isDown(catching);
    }
    if (inZone && !zoneOpen && isDown(catching)) {
      // The pallet dropped onto a tooth that was already moving along its face.
      slideEvents++;
      zoneOpen = true;
    }
    if (phi < target) return;
    if (isDown(catching)) {
      engaged[catching]++;
      maxRunAngle = Math.max(maxRunAngle, target - runStart);
      phi = target;
      wheelSpeed = 0;
      lock++;
      running = false;
      kick();
    } else {
      freeRunEvents++;
      lock++;
      inZone = false;
      zoneOpen = false;
    }
  }

  const m: EscapementModel = {
    get length() {
      return length;
    },
    set length(v) {
      length = clamp(v, LENGTH_RANGE.min, LENGTH_RANGE.max);
    },
    get driveTorque() {
      return driveTorque;
    },
    set driveTorque(v) {
      driveTorque = clamp(v, TORQUE_RANGE.min, TORQUE_RANGE.max);
    },
    get drag() {
      return drag;
    },
    set drag(v) {
      drag = clamp(v, DRAG_RANGE.min, DRAG_RANGE.max);
    },
    get pendulumAngle() {
      return theta;
    },
    get wheelAngle() {
      return phi;
    },
    lift: liftOf,
    engagements: (p) => engaged[p],
    step(dt) {
      time += dt;
      stepPendulum(dt);
      stepWheel(dt);
    },
    reset() {
      length = LENGTH_RANGE.default;
      driveTorque = TORQUE_RANGE.default;
      drag = DRAG_RANGE.default;
      time = 0;
      theta = phase0();
      omega = 0;
      amplitude = 0;
      peak = 0;
      period = 0;
      lastCrossing = -1;
      phi = 0;
      wheelSpeed = 0;
      lock = 0;
      running = false;
      runStart = 0;
      departureChecked = false;
      inZone = false;
      zoneOpen = false;
      engaged = { entry: 0, exit: 0 };
      released = { entry: 0, exit: 0 };
      slideEvents = 0;
      freeRunEvents = 0;
      maxRunAngle = 0;
      minReleaseClearance = Infinity;
    },
    get metrics(): Metrics {
      return {
        time,
        pendulumLength: length,
        driveTorque,
        drag,
        pendulumAngle: theta,
        amplitude,
        period,
        naturalPeriod: 2 * Math.PI * Math.sqrt(length / GRAVITY),
        wheelAngle: phi,
        wheelSpeed,
        teethAdvanced: phi / PITCH,
        holding: running ? "none" : palletOf(lock),
        entryEngagements: engaged.entry,
        exitEngagements: engaged.exit,
        entryReleases: released.entry,
        exitReleases: released.exit,
        entryLift: liftOf("entry") * PALLET_LEVER,
        exitLift: liftOf("exit") * PALLET_LEVER,
        minReleaseClearance: Number.isFinite(minReleaseClearance) ? minReleaseClearance : 0,
        slideEvents,
        freeRunEvents,
        maxRunAngle,
      };
    },
    get criterion() {
      const bothWorked = engaged.entry > 0 && engaged.exit > 0 && released.entry > 0 && released.exit > 0;
      const met = bothWorked && slideEvents === 0 && freeRunEvents === 0 && maxRunAngle <= DROP * (1 + 1e-9);
      return {
        met,
        detail: `engaged ${engaged.entry}/${engaged.exit}, released ${released.entry}/${released.exit}, slides ${slideEvents}, free runs ${freeRunEvents}, longest run ${maxRunAngle.toFixed(4)} rad of ${DROP.toFixed(4)}`,
      };
    },
  };
  return m;
}
