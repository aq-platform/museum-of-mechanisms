import { MARBLE } from "../../constants";
import { stageLayout } from "../../layout";
import type { Vec3Like } from "../../types";

/**
 * The shape of the vortex funnel (M07), in metres on the machine's axes. The funnel is a surface of revolution about the
 * vertical line through `CENTRE`. A marble leaves the entry rail tangentially on the wall of the funnel near the rim, circles
 * down it in a shrinking spiral and drops through the throat in the middle into a catch tray, from which a short rail leads to
 * the exit port. Ports and heights are those of `src/marble/layout.ts`.
 */

const layout = stageLayout("M07");

export const ENTRY = layout.entry;
export const EXIT = layout.exit;

/**
 * The compact funnel's axis. It stands 0.318 m east of the entry rail, about the radius of the rim, so the
 * rail meets the rim almost tangentially.
 */
export const CENTRE = { x: 2.293, z: 0.45 } as const;

/**
 * Radius at which the marble's centre leaves the entry rail and rolls on the wall. A compact bowl shortens the outer orbits;
 * the narrow throat retains the marble for the faster inner orbits, keeping every transit within the six-second budget.
 */
export const RIM_RADIUS = 0.32;
/** Radius of the throat: the wall ends here and a marble that gets this close to the axis falls through. */
export const THROAT_RADIUS = 0.012;
/** Height of the marble's centre on the wall at the rim and at the throat. */
export const RIM_HEIGHT = 6.88;
export const THROAT_HEIGHT = 6.34;
/**
 * Beyond the rim the wall flares out in a shallow lip, so a marble that leaves the entry rail a little wide still lands on the
 * wall and rolls in. The radius of its edge, and its slope (rise over run).
 */
export const FLARE_RADIUS = 0.4;
const FLARE_SLOPE = 0.15;
/** Exponent of the wall profile: 1 is a straight cone. */
const PROFILE_POWER = 0.94;

/** Height of the marble's centre when it sits on the wall at distance `r` from the axis. */
export function wallHeight(r: number): number {
  if (r > RIM_RADIUS) return RIM_HEIGHT + FLARE_SLOPE * (r - RIM_RADIUS);
  const x = (Math.max(r, THROAT_RADIUS) - THROAT_RADIUS) / (RIM_RADIUS - THROAT_RADIUS);
  return THROAT_HEIGHT + (RIM_HEIGHT - THROAT_HEIGHT) * x ** PROFILE_POWER;
}

export interface Ring {
  /** Distance from the axis. */
  readonly r: number;
  readonly y: number;
}

/**
 * The wall as rings from the throat out to the edge of the flare: the surface the marble touches, which is the path of its
 * centre moved a marble radius along the wall's normal (pointing up and toward the axis).
 */
export function wallRings(count: number): Ring[] {
  const path = Array.from({ length: count + 1 }, (_, i) => {
    const r = THROAT_RADIUS + ((FLARE_RADIUS - THROAT_RADIUS) * i) / count;
    return { r, y: wallHeight(r) };
  });
  return path.map((p, i) => {
    const a = path[Math.max(0, i - 1)] as Ring;
    const b = path[Math.min(count, i + 1)] as Ring;
    const length = Math.hypot(b.r - a.r, b.y - a.y);
    return { r: p.r + (MARBLE.radius * (b.y - a.y)) / length, y: p.y - (MARBLE.radius * (b.r - a.r)) / length };
  });
}

/** Triangle mesh of the wall for the physics: `segments` slices around the axis. */
export function wallMesh(rings: readonly Ring[], segments: number): { vertices: Float32Array; indices: Uint32Array } {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (const ring of rings) {
    for (let j = 0; j < segments; j++) {
      const a = (2 * Math.PI * j) / segments;
      vertices.push(CENTRE.x + ring.r * Math.cos(a), ring.y, CENTRE.z + ring.r * Math.sin(a));
    }
  }
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * segments + j;
      const b = i * segments + ((j + 1) % segments);
      const c = (i + 1) * segments + j;
      const d = (i + 1) * segments + ((j + 1) % segments);
      indices.push(a, c, b, b, c, d);
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

/** Length of the level run of rail at each port (m). */
const LEVEL_RUN = 0.05;

/**
 * The entry rail: a straight run from the entry port, heading south as the port requires, that falls to the rim of the wall
 * and ends there. The line passes at about the radius of the rim from the axis, so the marble leaves the rail already moving
 * round the funnel, a few degrees inward.
 */
export function entryPath(): Vec3Like[] {
  const z = CENTRE.z - Math.sqrt(RIM_RADIUS ** 2 - (CENTRE.x - ENTRY.position.x) ** 2);
  const { x, y, z: z0 } = ENTRY.position;
  // Level for the first few centimetres, as the port requires, then the fall to the wall.
  return [ENTRY.position, { x, y, z: z0 + LEVEL_RUN }, { x, y: RIM_HEIGHT, z }];
}

/** Direction (unit, horizontal) from the axis to the exit port: the way the catch tray slopes. */
const toExit = (() => {
  const dx = EXIT.position.x - CENTRE.x;
  const dz = EXIT.position.z - CENTRE.z;
  const length = Math.hypot(dx, dz);
  return { x: dx / length, z: dz / length };
})();

/** Unit vectors of the tray: `u` runs toward the exit port, `w` across it (both horizontal). */
export const TRAY_AXES = { u: toExit, w: { x: -toExit.z, z: toExit.x } } as const;

/** How far the exit rail's start stands above the exit port (m): the fall that sets the speed at the port. */
const RAIL_DROP = 0.06;
/** Slope of the tray floor toward the exit port, and across it toward the valley line. */
const SLOPE_AHEAD = Math.tan((16 * Math.PI) / 180);
const SLOPE_ACROSS = Math.tan((8 * Math.PI) / 180);
/** Where the pan narrows to its neck and the exit rail starts, along the pan from the axis (m). */
const NECK_AT = 0.2;
const HALF = 0.15;

/**
 * The catch tray under the throat: a shallow pan whose floor is a valley that falls toward the exit port, with walls that
 * narrow to a neck just wide enough for one marble, where the exit rail starts. A marble leaves the throat with sideways speed
 * and drops a few centimetres into the pan; the walls keep it in, the impacts take most of its speed, and the floor rolls it to the
 * neck, which also centres it on the rail. Distances `s` run along `u` and `q` along `w`, both from the axis.
 */
export const TRAY = {
  /** Half the side of the square part of the pan, and where the floor ends beyond it. */
  half: HALF,
  end: 0.34,
  /** Slope of the floor along the valley and across it. */
  slopeAhead: SLOPE_AHEAD,
  slopeAcross: SLOPE_ACROSS,
  /** Height of the floor at the edge of the pan, on the axis: it puts the marble's centre RAIL_DROP above the port at the neck. */
  floorTop: EXIT.position.y + RAIL_DROP - MARBLE.radius + NECK_AT * SLOPE_AHEAD + HALF * SLOPE_ACROSS,
  /** Height of the walls above the floor at the edge of the pan. */
  wallHeight: 0.07,
  wallThickness: 0.006,
  /** Half the clear width of the neck, and where the narrowing starts and ends along the pan. */
  neckHalf: 0.0175,
  taperStart: -0.02,
  taperEnd: NECK_AT,
  /** Where the exit rail starts, at the neck. */
  railStart: NECK_AT,
} as const;

/** Height of the tray floor at (s, q). */
export function trayFloor(s: number, q: number): number {
  return TRAY.floorTop - s * TRAY.slopeAhead + (Math.abs(q) - TRAY.half) * TRAY.slopeAcross;
}

/** World position of the tray point (s, q) at height `y`. */
export function trayPoint(s: number, q: number, y: number): Vec3Like {
  const { u, w } = TRAY_AXES;
  return { x: CENTRE.x + u.x * s + w.x * q, y, z: CENTRE.z + u.z * s + w.z * q };
}

/** The tray floor as a triangle mesh: four planar facets meeting along the valley line. */
export function trayMesh(): { vertices: Float32Array; indices: Uint32Array } {
  const { half, end } = TRAY;
  const vertices: number[] = [];
  for (const s of [-half, end]) {
    for (const q of [-half, 0, half]) {
      const p = trayPoint(s, q, trayFloor(s, q));
      vertices.push(p.x, p.y, p.z);
    }
  }
  // Vertices 0..5: (s, q) = (-h,-h) (-h,0) (-h,h) (end,-h) (end,0) (end,h).
  return { vertices: new Float32Array(vertices), indices: new Uint32Array([0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5]) };
}

/** A straight vertical wall standing on the tray: its centre, half length, half thickness and yaw about the vertical. */
export interface Wall {
  readonly x: number;
  readonly z: number;
  readonly halfLength: number;
  readonly halfThickness: number;
  readonly yaw: number;
  readonly bottom: number;
  readonly top: number;
}

/**
 * The walls of the tray: the back and the two sides narrowing to the neck.
 * Each wall is given by its inner face in (s, q) and stands outside it.
 */
export function trayWalls(): Wall[] {
  const { half, wallHeight, wallThickness: t, neckHalf, taperStart, taperEnd } = TRAY;
  const wallTop = TRAY.floorTop + wallHeight;
  type Point = readonly [number, number];
  const wall = (a: Point, b: Point, outward: Point): Wall => {
    const ds = b[0] - a[0];
    const dq = b[1] - a[1];
    const length = Math.hypot(ds, dq);
    const flip = -dq * outward[0] + ds * outward[1] < 0 ? -1 : 1;
    const ns = (-dq / length) * flip;
    const nq = (ds / length) * flip;
    const mid = trayPoint((a[0] + b[0]) / 2 + (ns * t) / 2, (a[1] + b[1]) / 2 + (nq * t) / 2, 0);
    const far = trayPoint(b[0], b[1], 0);
    const near = trayPoint(a[0], a[1], 0);
    return {
      x: mid.x,
      z: mid.z,
      halfLength: length / 2,
      halfThickness: t / 2,
      yaw: -Math.atan2(far.z - near.z, far.x - near.x),
      bottom: trayFloor(Math.max(a[0], b[0]), 0) - 0.02,
      top: wallTop,
    };
  };
  const sides = [1, -1].flatMap((k) => [
    wall([-half, k * half], [taperStart, k * half], [0, k]),
    wall([taperStart, k * half], [taperEnd, k * neckHalf], [0, k]),
  ]);
  return [wall([-half, -half], [-half, half], [-1, 0]), ...sides];
}

const SAMPLES = 6;

/**
 * The exit rail: a smooth curve from the neck of the tray to the exit port, heading north there. It falls evenly, apart from a
 * level run of rail at the port, so the marble leaves at the speed that fall gives it.
 */
export function exitPath(): Vec3Like[] {
  const start = trayPoint(TRAY.railStart, 0, trayFloor(TRAY.railStart, 0) + MARBLE.radius);
  const chord = Math.hypot(EXIT.position.x - start.x, EXIT.position.z - start.z);
  const m1 = { x: Math.cos(EXIT.heading) * chord, z: Math.sin(EXIT.heading) * chord };
  const levelFraction = LEVEL_RUN / chord;
  return Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const t = i / SAMPLES;
    const h00 = 2 * t ** 3 - 3 * t ** 2 + 1;
    const h10 = t ** 3 - 2 * t ** 2 + t;
    const h01 = -2 * t ** 3 + 3 * t ** 2;
    const h11 = t ** 3 - t ** 2;
    return {
      x: start.x * h00 + toExit.x * chord * h10 + EXIT.position.x * h01 + m1.x * h11,
      y: start.y + (EXIT.position.y - start.y) * Math.min(1, t / (1 - levelFraction)),
      z: start.z * h00 + toExit.z * chord * h10 + EXIT.position.z * h01 + m1.z * h11,
    };
  });
}

/** How much of a rail is left bare, at its start and at its end (m). */
export interface Bare {
  readonly start: number;
  readonly end: number;
}

/**
 * Low walls on both sides of a rail, `clearance` from its centre line, that keep a marble that arrives with a little sideways
 * drift or spin on the rail. They follow the rail segment by segment and leave the given lengths of its ends bare (a port is
 * plain rail).
 */
export function guardWalls(path: readonly Vec3Like[], clearance: number, bare: Bare): Wall[] {
  const { wallThickness: t } = TRAY;
  const first = path[0] as Vec3Like;
  const last = path[path.length - 1] as Vec3Like;
  const along = (p: Vec3Like, from: Vec3Like): number => Math.hypot(p.x - from.x, p.z - from.z);
  const walls: Wall[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const p = path[i] as Vec3Like;
    const q = path[i + 1] as Vec3Like;
    const full = Math.hypot(q.x - p.x, q.z - p.z);
    const at = (keep: number): Vec3Like => ({
      x: p.x + ((q.x - p.x) * keep) / full,
      y: p.y + ((q.y - p.y) * keep) / full,
      z: p.z + ((q.z - p.z) * keep) / full,
    });
    // Keep the part of this segment that lies between `bare.start` from the first point and `bare.end` from the last.
    const from = Math.max(0, bare.start - along(p, first));
    const to = Math.min(full, full - (bare.end - along(q, last)));
    if (to - from <= 0.02) continue;
    const a = at(from);
    const b = at(to);
    const length = to - from;
    const nx = -(q.z - p.z) / full;
    const nz = (q.x - p.x) / full;
    for (const side of [1, -1]) {
      walls.push({
        x: (a.x + b.x) / 2 + side * nx * (clearance + t / 2),
        z: (a.z + b.z) / 2 + side * nz * (clearance + t / 2),
        halfLength: length / 2 + 0.004,
        halfThickness: t / 2,
        yaw: -Math.atan2(q.z - p.z, q.x - p.x),
        bottom: Math.min(a.y, b.y) - 0.02,
        top: Math.max(a.y, b.y) + 0.032,
      });
    }
  }
  return walls;
}

/** Height of the top of the base plate the funnel stands on, and its thickness. */
export const BASE = { top: 6.1, thickness: 0.04 } as const;
