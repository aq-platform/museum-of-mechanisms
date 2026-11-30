import { GRAVITY, MARBLE } from "../../constants";
import type { Vec3Like } from "../../types";
import { TRACK } from "./track";
import type { Track } from "./track";

/** The three pendulums of M09: their motion, and the check that marbles pass them only through the gaps. */

export const PENDULUM = {
  /** From pivot to the centre of the tip (m). */
  length: 0.22,
  /** Sideways reach of the tip each way (m). */
  amplitude: 0.04,
  /** Each pendulum is this far behind the one before it in its swing (rad of phase). */
  lag: 1.9,
  /** Radius of the tip and of the arm (m). */
  tip: 0.003,
  /** Height of the lowest point of the hanging tip relative to a marble centre on the rail (m): just under it, clear of the rods. */
  bottom: -0.001,
} as const;

/** Angular frequency of a pendulum of this length (rad/s). */
export const OMEGA = Math.sqrt(GRAVITY / PENDULUM.length);
/** A marble centre and the tip centre this close sideways, at the tip's line, are in contact (m). */
export const CONTACT = MARBLE.radius + PENDULUM.tip;
/** A crossing is clear when the tip is within this of touching the marble or further (m); the guard strips leave 4 mm. */
const CLEAR_MARGIN = 0.003;
/** A tip closer than this to the line of a marble's centre has gone through it (m): a tip radius and the sideways play. */
const PASSED_THROUGH = PENDULUM.tip + 0.002;
/** A marble that is slower than this, next to a pendulum, is waiting for it (m/s). */
const WAITING_SPEED = 0.1;
/** How far before a pendulum a marble counts as waiting at it (m). */
const WAITING_DISTANCE = 0.05;

export interface PendulumFrame {
  /** Pivot of each pendulum. */
  readonly pivots: readonly Vec3Like[];
  /** Unit direction of the gate straight and the unit normal the tips swing along, both in (x, z). */
  readonly dx: number;
  readonly dz: number;
}

export function pendulumFrame(track: Track): PendulumFrame {
  const { from, dx, dz } = track.gate;
  return {
    dx,
    dz,
    pivots: TRACK.spots.map((d) => ({
      x: from.x + dx * d,
      y: track.gateY(d) + PENDULUM.length + PENDULUM.bottom,
      z: from.z + dz * d,
    })),
  };
}

/** Sideways displacement of the tip of pendulum `i` at time `t` (m), positive towards the normal (dz, -dx). */
export function tipOffset(i: number, t: number, phase: number): number {
  return PENDULUM.amplitude * Math.sin(OMEGA * t - i * PENDULUM.lag + phase);
}

/** Roll of pendulum `i`'s arm about the gate direction that puts its tip at `tipOffset`. */
export function armAngle(i: number, t: number, phase: number): number {
  return Math.asin(tipOffset(i, t, phase) / PENDULUM.length);
}

export interface GateReport {
  /** Marbles that crossed a pendulum's line while its tip was clear of them. */
  readonly gapCrossings: number;
  /** Marbles that crossed a pendulum's line while its tip was passing close beside them and shouldered them aside. */
  readonly grazedCrossings: number;
  /** Marbles that crossed a pendulum's line with its tip through the line of their centres. Always 0: a pendulum cannot be passed. */
  readonly blockedCrossings: number;
  /** Times a marble came to wait at a pendulum. */
  readonly waits: number;
}

interface MarbleState {
  /** Distance past each pendulum's line at the last step. */
  along: number[];
  /** Whether the marble is waiting at each pendulum. */
  waiting: boolean[];
}

/**
 * Watches the marbles at the pendulums. A marble crosses pendulum `i` when its centre passes the pendulum's line; the
 * crossing is through a gap when the tip is clear of the marble; when a tip is closing as the marble goes by, the marble is
 * shouldered aside within the guard strips and the crossing counts as a graze.
 */
export class GateMonitor {
  private readonly states = new Map<number, MarbleState>();
  private gap = 0;
  private grazed = 0;
  private blocked = 0;
  private waited = 0;

  constructor(private readonly frame: PendulumFrame) {}

  reset(): void {
    this.states.clear();
    this.gap = 0;
    this.grazed = 0;
    this.blocked = 0;
    this.waited = 0;
  }

  report(): GateReport {
    return { gapCrossings: this.gap, grazedCrossings: this.grazed, blockedCrossings: this.blocked, waits: this.waited };
  }

  /**
   * One step. `tips[i]` is the sideways offset of pendulum `i`'s tip; `onWait(i)` is called when a marble comes to wait at
   * pendulum `i`.
   */
  update(marbles: readonly { id: number; position: Vec3Like; speed: number }[], tips: readonly number[], onWait: (i: number) => void): void {
    const { dx, dz, pivots } = this.frame;
    for (const m of marbles) {
      let state = this.states.get(m.id);
      if (state === undefined) {
        state = { along: pivots.map(() => Number.NaN), waiting: pivots.map(() => false) };
        this.states.set(m.id, state);
      }
      pivots.forEach((pivot, i) => {
        const rx = m.position.x - pivot.x;
        const rz = m.position.z - pivot.z;
        const along = rx * dx + rz * dz;
        const side = rx * dz - rz * dx;
        const gap = Math.abs((tips[i] as number) - side);
        const before = state.along[i] as number;
        state.along[i] = along;
        // Other stages can cross the gate in plan view at a different height.
        // Only marbles on this rail can wait at or pass one of its pendulums.
        const railY = pivot.y - PENDULUM.length - PENDULUM.bottom;
        if (Math.abs(side) > 2 * CONTACT || Math.abs(m.position.y - railY) > 2 * MARBLE.radius) return;
        if (before < 0 && along >= 0) {
          if (gap >= CONTACT - CLEAR_MARGIN) this.gap++;
          else if (gap >= PASSED_THROUGH) this.grazed++;
          else this.blocked++;
          state.waiting[i] = false;
        } else if (along < 0 && along > -WAITING_DISTANCE && m.speed < WAITING_SPEED && gap < CONTACT + 0.01) {
          if (state.waiting[i] !== true) {
            state.waiting[i] = true;
            this.waited++;
            onWait(i);
          }
        }
      });
    }
  }
}
