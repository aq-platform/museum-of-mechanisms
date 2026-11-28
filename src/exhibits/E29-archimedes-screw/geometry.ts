/**
 * The dimensions of the Archimedes screw, in metres, in the exhibit's frame: origin at the centre of the plinth top,
 * x across the hall, y up, z along it. Shared by the model (where the water goes) and the view (what is drawn).
 * Pure numbers: no Three.js and no DOM.
 */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The helical flight and the trough it turns in. */
export const SCREW = {
  /** Length of the trough along the axis. */
  length: 1.25,
  /** Outer radius of the flight. */
  outerRadius: 0.1,
  shaftRadius: 0.035,
  troughRadius: 0.108,
  /** Axial advance of one full turn of the flight. */
  pitch: 0.5,
} as const;

/** The flight's angle to the axis at its outer edge. Water stays in a pocket only while the screw is tilted less than this. */
export const FLIGHT_ANGLE = Math.atan(SCREW.pitch / (2 * Math.PI * SCREW.outerRadius));

/** Water that fills one pocket (one pitch of the flight) when the pocket is brimming, in cubic metres. */
export const POCKET_VOLUME = (Math.PI * (SCREW.outerRadius ** 2 - SCREW.shaftRadius ** 2) * SCREW.pitch) / 2;

/** Gears between the hand crank and the screw shaft: the crank gear has twice as many teeth, so the screw turns twice as fast. */
export const GEARS = { screwTeeth: 12, crankTeeth: 24, module: 0.005, thickness: 0.016 } as const;
export const GEAR_RATIO = GEARS.crankTeeth / GEARS.screwTeeth;
/** Distance between the two gear axes, and the position of the gear pair beyond the top end of the trough. */
export const GEAR_CENTRE_DISTANCE = ((GEARS.screwTeeth + GEARS.crankTeeth) * GEARS.module) / 2;
export const GEAR_AXIAL_OFFSET = 0.2;

export const DEG = Math.PI / 180;
export const TILT = { min: 24 * DEG, max: 34 * DEG, initial: 26 * DEG } as const;
export const IMMERSION = { min: 0.3, max: 0.75, initial: 0.6 } as const;
export const CRANK = { min: 1, max: 6, initial: 3 } as const;

export interface BoxXZ {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly floorY: number;
}

export const BASE = { halfWidth: 0.9, halfDepth: 0.32, thickness: 0.02 } as const;
export const WALL = { thickness: 0.015, lowerHeight: 0.18, upperHeight: 0.065 } as const;
/** The lower tank is fixed. Its surface at the start (all the water in it) sets how deep the screw's foot sits. */
export const LOWER_TANK: BoxXZ = { x0: -0.86, x1: -0.25, z0: -0.25, z1: 0.25, floorY: BASE.thickness };
export const PIVOT_X = -0.64;
export const START_SURFACE = 0.18;

/** Number and volume of the water particles. 200 × 0.25 L fills the lower tank 0.16 m deep. */
export const WATER = { count: 200, unitVolume: 0.00025, radius: 0.02 } as const;

const PIPE_Z = -0.17;
const PIPE_END_Y = 0.27;
export const PIPE_SECONDS = 1.2;
/** The upper tank drains through the return pipe as a linear reservoir with this time constant, in seconds. */
export const DRAIN_SECONDS = 1.2;

export interface Layout {
  readonly tilt: number;
  /** Centre of the trough's lower end. */
  readonly pivot: { readonly x: number; readonly y: number };
  /** Centre of the trough's upper end. */
  readonly top: { readonly x: number; readonly y: number };
  readonly upper: BoxXZ;
  /** The return pipe from the upper tank's outlet to above the lower tank. */
  readonly pipe: readonly [Vec3, Vec3, Vec3];
}

/** How much of the foot of the screw is under water, 0-1, sets the pivot height. */
export function pivotHeight(immersion: number): number {
  return START_SURFACE + SCREW.outerRadius - 2 * SCREW.outerRadius * immersion;
}

export function layoutFor(tilt: number, immersion: number): Layout {
  const pivot = { x: PIVOT_X, y: pivotHeight(immersion) };
  const top = { x: pivot.x + SCREW.length * Math.cos(tilt), y: pivot.y + SCREW.length * Math.sin(tilt) };
  const floorY = top.y - 0.2;
  const upper: BoxXZ = { x0: top.x, x1: top.x + 0.32, z0: -0.22, z1: 0.22, floorY };
  const outlet = { x: top.x + 0.12, y: floorY, z: PIPE_Z };
  const lowerCentre = (LOWER_TANK.x0 + LOWER_TANK.x1) / 2;
  return {
    tilt,
    pivot,
    top,
    upper,
    pipe: [outlet, { x: outlet.x, y: floorY - 0.05, z: PIPE_Z }, { x: lowerCentre, y: PIPE_END_Y, z: PIPE_Z }],
  };
}

/** Fraction of a brimming pocket that holds water at this tilt and immersion: zero when the tilt reaches the flight angle. */
export function fillFraction(tilt: number, immersion: number): number {
  return immersion * Math.max(0, 1 - Math.tan(tilt) / Math.tan(FLIGHT_ANGLE));
}

/** The point a fraction `f` (0-1) of the way along the return pipe, by length. */
export function pipePoint(pipe: Layout["pipe"], f: number): Vec3 {
  const a = pipe[0];
  const b = pipe[1];
  const c = pipe[2];
  const first = Math.hypot(b.x - a.x, b.y - a.y);
  const second = Math.hypot(c.x - b.x, c.y - b.y);
  const at = Math.min(1, Math.max(0, f)) * (first + second);
  const [p, q, t] = at <= first ? [a, b, at / first] : [b, c, (at - first) / second];
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z };
}

/** A point on the trough's axis `s` metres from its lower end, plus `depth` metres below the axis, perpendicular to it. */
export function troughPoint(layout: Layout, s: number, depth: number): { x: number; y: number } {
  const c = Math.cos(layout.tilt);
  const n = Math.sin(layout.tilt);
  return { x: layout.pivot.x + s * c + depth * n, y: layout.pivot.y + s * n - depth * c };
}
