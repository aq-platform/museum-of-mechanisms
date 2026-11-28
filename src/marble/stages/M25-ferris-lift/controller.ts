import { Quaternion, Vector3 } from "three";
import type { Vec3Like } from "../../types";
import { CRADLE, GATE_POINT, GONDOLAS, PITCH, WHEEL, cradlePose, railY } from "./geometry";

/** How the wheel keeps time (seconds, and metres per second). */
export const TIMING = {
  /** The shortest rest at each station. */
  dwell: 0.1,
  /** The speed of a marble carried round the wheel, which stays below the 0.75 m/s at which Rapier's CCD fights a moving rail. */
  carry: 0.7,
  /** How quickly the wheel gets up to that speed (m/s²). */
  accel: 3.5,
  /** A pin or a gate takes this long to travel all the way. */
  pin: 0.1,
  /** A cradle takes this long to tip all the way. */
  tip: 0.35,
  /** A cradle starts to tip this long before it reaches the top. */
  early: 0.4,
} as const;

/** How far from the gate a marble counts as being at it: what a marble at 0.8 m/s covers while the gate rises and a little more (m). */
const GATE_REACH = 0.2;

/** How far from the gate a marble is when the gate opens for it (m). */
const GATE_WATCH = 0.6;

/** A marble slower than this has come to rest in its cradle (m/s). */
const SETTLED = 0.05;

export interface Body {
  readonly position: Vec3Like;
  readonly velocity: Vec3Like;
}

export type Phase = "dwell" | "closing" | "moving";

const approach = (value: number, target: number, step: number): number =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

/** Length of the path a cradle follows in one quarter turn (m). */
const QUARTER = PITCH * WHEEL.radius;

/** Time of one quarter turn: a ramp up to the carrying speed, a steady run, a ramp down (s). */
export const MOVE_TIME = QUARTER / TIMING.carry + TIMING.carry / TIMING.accel;

/** How far through a quarter turn (0-1) the wheel is `t` seconds after it set off: trapezoidal speed, so no marble outruns `carry`. */
export function travelled(t: number): number {
  const ramp = TIMING.carry / TIMING.accel;
  const x = Math.min(MOVE_TIME, Math.max(0, t));
  const left = MOVE_TIME - x;
  const s = (d: number): number => 0.5 * TIMING.accel * d * d;
  if (x < ramp) return s(x) / QUARTER;
  if (left < ramp) return (QUARTER - s(left)) / QUARTER;
  return (s(ramp) + TIMING.carry * (x - ramp)) / QUARTER;
}

/** Where a cradle is, ready to tell whether a marble is in it. */
interface Slot {
  position: Vector3;
  /** The inverse of the cradle's orientation. */
  inverse: Quaternion;
}

/**
 * The wheel's drive. It rests at a station, with a cradle at the bottom taking a marble from the gate and a cradle at the top
 * tipped with its stop lifted. When the marble at the bottom has come to rest and the one at the top has rolled out, the gate
 * and the stops close, the cradles settle level, and the wheel turns a quarter. It turns only when a marble is aboard.
 */
export class LiftController {
  phase: Phase = "dwell";
  /** Quarter turns completed. */
  index = 0;
  /** Time since the current quarter turn began (s). */
  moved = 0;
  /** Time at this station (s). */
  elapsed = 0;
  /** The gate: 1 open, 0 closed. */
  gate = 1;
  /** The stop of each cradle: 1 lifted (open), 0 down (closed). */
  readonly stops: number[] = Array.from({ length: GONDOLAS }, () => 0);
  /** The tip of each cradle: 0 level, 1 fully tipped. */
  readonly tips: number[] = Array.from({ length: GONDOLAS }, () => 0);

  private readonly slots: Slot[] = Array.from({ length: GONDOLAS }, () => ({ position: new Vector3(), inverse: new Quaternion() }));
  private readonly scratch = new Vector3();

  reset(): void {
    this.phase = "dwell";
    this.index = 0;
    this.moved = 0;
    this.elapsed = 0;
    this.gate = 1;
    this.stops.fill(0);
    this.tips.fill(0);
  }

  /** Angle of the wheel (radians); cradle 0 is at the bottom when it is 0. */
  angle(): number {
    return (this.index + travelled(this.moved)) * PITCH;
  }

  /** The cradle at the bottom when the wheel rests. */
  bottom(): number {
    return (GONDOLAS - (this.index % GONDOLAS)) % GONDOLAS;
  }

  /** The cradle at the top when the wheel rests. */
  top(): number {
    return (this.bottom() + GONDOLAS / 2) % GONDOLAS;
  }

  /** The pose angle of cradle `slot`. */
  phi(slot: number): number {
    return this.angle() + slot * PITCH;
  }

  step(dt: number, marbles: readonly Body[]): void {
    if (this.phase === "moving") {
      this.moved += dt;
      // The cradle coming up to the top tips as it arrives, so that a marble can roll out as soon as the wheel stops.
      const arriving = (this.bottom() + 1) % GONDOLAS;
      for (let i = 0; i < GONDOLAS; i++) {
        const target = i === arriving && this.moved >= MOVE_TIME - TIMING.early ? 1 : 0;
        this.tips[i] = approach(this.tips[i] as number, target, dt / TIMING.tip);
      }
      if (this.moved >= MOVE_TIME) {
        this.index += 1;
        this.moved = 0;
        this.phase = "dwell";
        this.elapsed = 0;
      }
      return;
    }
    this.elapsed += dt;
    this.locate();
    const top = this.top();
    const resting = this.phase === "dwell";
    const aboard = this.aboard(marbles);

    // The gate opens when a marble is coming or nothing is aboard, so that a marble that arrives at an idle wheel goes straight in.
    const wanted = resting && (!aboard || this.nearGate(marbles, GATE_WATCH));
    this.gate = approach(this.gate, wanted ? 1 : 0, dt / TIMING.pin);
    for (let i = 0; i < GONDOLAS; i++) {
      const release = resting && i === top ? 1 : 0;
      this.stops[i] = approach(this.stops[i] as number, release, dt / TIMING.pin);
      this.tips[i] = approach(this.tips[i] as number, release, dt / TIMING.tip);
    }

    const loading = this.cradleBusy(this.bottom(), marbles, true) || this.nearGate(marbles, GATE_REACH);
    if (resting) {
      if (this.elapsed >= TIMING.dwell && !loading && aboard && !this.cradleBusy(top, marbles, false)) {
        this.phase = "closing";
        this.elapsed = 0;
      }
    } else if (loading) {
      // A marble came down to the gate while it was closing: open it again rather than catch the marble on it.
      this.phase = "dwell";
    } else if (this.gate === 0 && this.stops.every((s) => s === 0) && this.tips.every((t) => t === 0)) {
      this.phase = "moving";
      this.moved = 0;
    }
  }

  /** Works out where each cradle is now. */
  private locate(): void {
    for (let i = 0; i < GONDOLAS; i++) {
      const pose = cradlePose(this.phi(i), this.tips[i] as number);
      const slot = this.slots[i] as Slot;
      slot.position.copy(pose.position);
      slot.inverse.copy(pose.rotation).invert();
    }
  }

  /** The marble is in cradle `slot` or just past its ends. */
  private inCradle(slot: number, m: Body): boolean {
    const { position, inverse } = this.slots[slot] as Slot;
    const local = this.scratch.set(m.position.x, m.position.y, m.position.z).sub(position).applyQuaternion(inverse);
    return Math.abs(local.x) <= CRADLE.length / 2 + 0.03 && Math.abs(local.z) <= 0.04 && Math.abs(local.y - railY(local.x)) <= 0.05;
  }

  /** A marble is in cradle `slot` or just past its ends; with `movingOnly`, only a marble that has not come to rest counts. */
  private cradleBusy(slot: number, marbles: readonly Body[], movingOnly: boolean): boolean {
    return marbles.some((m) => this.inCradle(slot, m) && (!movingOnly || Math.hypot(m.velocity.x, m.velocity.y, m.velocity.z) > SETTLED));
  }

  /** A marble is within `reach` of the gate and not yet in the cradle at the bottom. */
  private nearGate(marbles: readonly Body[], reach: number): boolean {
    const bottom = this.bottom();
    return marbles.some(
      (m) =>
        Math.hypot(m.position.x - GATE_POINT.x, m.position.y - GATE_POINT.y, m.position.z - GATE_POINT.z) < reach &&
        !this.inCradle(bottom, m),
    );
  }

  /** Any marble in any cradle. */
  private aboard(marbles: readonly Body[]): boolean {
    for (let i = 0; i < GONDOLAS; i++) if (this.cradleBusy(i, marbles, false)) return true;
    return false;
  }
}
