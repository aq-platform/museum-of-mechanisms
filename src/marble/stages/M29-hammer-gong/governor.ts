import { MARBLE, MARBLE_MASS } from "../../constants";
import type { MarbleHandle, Vec3Like } from "../../types";

/**
 * The speed governor: a brake along the track that takes speed off a marble that runs faster than the limit, and does
 * nothing to a slower one. The marble's roll and its travel are slowed together, so it keeps rolling rather than skidding.
 * Without it a marble would reach the foot of the 1.1 m descent at over 3 m/s, and the port standard asks for 0.3-0.8 m/s
 * at the exit.
 */
export const GOVERNOR = {
  /** The speed above which the brake acts (m/s). */
  limit: 0.95,
  /** How fast the excess speed is taken off (1/s). */
  rate: 120,
  /** A marble within this distance of the track is governed (m). */
  reach: 0.05,
} as const;

const SPIN_INERTIA = 0.4 * MARBLE_MASS * MARBLE.radius ** 2;

interface Piece {
  readonly a: Vec3Like;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly length: number;
}

export class Governor {
  private readonly pieces: Piece[] = [];

  /** `tracks` are the marble's centre lines that the brake acts along. */
  constructor(tracks: readonly (readonly Vec3Like[])[]) {
    for (const track of tracks) {
      for (let i = 0; i + 1 < track.length; i++) {
        const a = track[i] as Vec3Like;
        const b = track[i + 1] as Vec3Like;
        const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        if (length < 1e-9) continue;
        this.pieces.push({ a, dx: (b.x - a.x) / length, dy: (b.y - a.y) / length, dz: (b.z - a.z) / length, length });
      }
    }
  }

  private onTrack(p: Vec3Like): boolean {
    for (const { a, dx, dy, dz, length } of this.pieces) {
      const rx = p.x - a.x;
      const ry = p.y - a.y;
      const rz = p.z - a.z;
      const s = Math.min(length, Math.max(0, rx * dx + ry * dy + rz * dz));
      if (Math.hypot(rx - dx * s, ry - dy * s, rz - dz * s) < GOVERNOR.reach) return true;
    }
    return false;
  }

  /** Brakes the marbles on the track for one step of `dt`. Returns the speed of the fastest marble on it (m/s). */
  apply(marbles: readonly MarbleHandle[], dt: number): number {
    let fastest = 0;
    const take = 1 - Math.exp(-GOVERNOR.rate * dt);
    for (const { body } of marbles) {
      if (!this.onTrack(body.translation())) continue;
      const v = body.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      fastest = Math.max(fastest, speed);
      if (speed <= GOVERNOR.limit) continue;
      const factor = (speed - (speed - GOVERNOR.limit) * take) / speed - 1;
      const w = body.angvel();
      body.applyImpulse({ x: MARBLE_MASS * v.x * factor, y: MARBLE_MASS * v.y * factor, z: MARBLE_MASS * v.z * factor }, true);
      body.applyTorqueImpulse({ x: SPIN_INERTIA * w.x * factor, y: SPIN_INERTIA * w.y * factor, z: SPIN_INERTIA * w.z * factor }, true);
    }
    return fastest;
  }
}
