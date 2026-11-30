import type { Vec3Like } from "../../types";
import { CENTRE, FLARE_RADIUS, RIM_HEIGHT, RIM_RADIUS, THROAT_HEIGHT } from "./geometry";

/** A marble counts as on the wall of the funnel inside this distance from the axis (m): the flare and a little beyond. */
const ON_WALL = FLARE_RADIUS + 0.03;
/** and between these heights, centre of the marble. */
const WALL_FLOOR = THROAT_HEIGHT - 0.03;
/** A marble this far below the throat has dropped through it: the wall is nowhere lower than the throat. */
const DROPPED = 0.015;
/** Marbles come onto the wall within this distance of the rim (m). */
const RIM_BAND = 0.08;
const WALL_CEILING = RIM_HEIGHT + 0.05;

const TAU = 2 * Math.PI;

interface Track {
  /** Net angle about the axis since the marble reached the wall (radians). */
  angle: number;
  last: number;
}

/**
 * Counts how many times each marble goes round the funnel's axis between reaching the wall and dropping through the throat.
 * A pure bookkeeper on positions: feed it every marble every step.
 */
export class OrbitCounter {
  private readonly tracks = new Map<number, Track>();
  private readonly orbits: number[] = [];

  /** Orbits of every marble that has dropped through the throat, in order. */
  get drops(): readonly number[] {
    return this.orbits;
  }

  update(id: number, p: Vec3Like): void {
    const dx = p.x - CENTRE.x;
    const dz = p.z - CENTRE.z;
    const r = Math.hypot(dx, dz);
    const track = this.tracks.get(id);
    if (track !== undefined && r <= ON_WALL && p.y < THROAT_HEIGHT - DROPPED) {
      this.orbits.push(Math.abs(track.angle) / TAU);
      this.tracks.delete(id);
      return;
    }
    if (r > ON_WALL || p.y < WALL_FLOOR || p.y > WALL_CEILING) {
      this.tracks.delete(id);
      return;
    }
    const a = Math.atan2(dz, dx);
    if (track === undefined) {
      // A marble starts its orbits where it comes onto the wall, at the rim; one bouncing in the tray below does not.
      if (r > RIM_RADIUS - RIM_BAND) this.tracks.set(id, { angle: 0, last: a });
      return;
    }
    let d = a - track.last;
    if (d > Math.PI) d -= TAU;
    else if (d < -Math.PI) d += TAU;
    track.angle += d;
    track.last = a;
  }

  reset(): void {
    this.tracks.clear();
    this.orbits.length = 0;
  }
}
