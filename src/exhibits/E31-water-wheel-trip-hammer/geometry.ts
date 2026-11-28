/**
 * The dimensions of the water wheel and trip hammer, in metres, in the exhibit's frame: origin at the centre of the
 * plinth top, x across the hall, y up, z along it. The wheel's axle runs along z. Shared by the model (where the water
 * goes, how the cam lifts the hammer) and the view (what is drawn). Pure numbers: no Three.js and no DOM.
 *
 * Angles of the wheel are measured clockwise from the top, seen from +z, in radians.
 */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface BoxXZ {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly floorY: number;
}

export const DEG = Math.PI / 180;
export const TWO_PI = 2 * Math.PI;

/** The overshot wheel: water arrives at the top and fills buckets on the descending side. */
export const WHEEL = {
  cx: 0.05,
  cy: 0.75,
  /** Outer radius of the rim. */
  rimRadius: 0.5,
  /** Width of the buckets along the axle. */
  width: 0.4,
  buckets: 12,
  hubRadius: 0.07,
  axleRadius: 0.03,
  /** Moment of inertia of the empty wheel and its cam drum, in kg m². */
  inertia: 2.5,
} as const;

/** Water that a bucket holds, in particles, and where each one sits in the bucket's frame. */
export const BUCKET_CAPACITY = 12;
const SLOT_COLUMNS = 3;
const SLOT_COLUMN_STEP = 0.032;
const SLOT_ROW_STEP = 0.035;
const SLOT_INNER_RADIUS = 0.385;
/** Radius of slot j from the axle, in metres. */
export const SLOT_RADIUS: readonly number[] = Array.from({ length: BUCKET_CAPACITY }, (_, j) => SLOT_INNER_RADIUS + SLOT_ROW_STEP * Math.floor(j / SLOT_COLUMNS));
/** Angle of slot j ahead of the bucket's centre, in radians. */
export const SLOT_ANGLE: readonly number[] = Array.from({ length: BUCKET_CAPACITY }, (_, j) => {
  const column = (j % SLOT_COLUMNS) - (SLOT_COLUMNS - 1) / 2;
  return (column * SLOT_COLUMN_STEP) / ((SLOT_RADIUS[j] as number) || 1);
});
/** Place of slot j across the width of the bucket, in metres. */
export const SLOT_Z: readonly number[] = Array.from({ length: BUCKET_CAPACITY }, (_, j) => (((j * 0.6180339887498949) % 1) - 0.5) * 0.24);

/**
 * A bucket tips its water out between these angles. Water at the top of the pile leaves first, the bottom layer last,
 * so the stream out of the bucket is spread over the whole span.
 */
export const SPILL = { start: 100 * DEG, end: 170 * DEG } as const;

/** The head of the pile (slot `j`) spills when the bucket reaches this angle. */
export function spillAngle(j: number): number {
  return SPILL.end - ((SPILL.end - SPILL.start) * (j + 0.5)) / BUCKET_CAPACITY;
}

/** Number and volume of the water particles: 100 × 0.25 L. */
export const WATER = { count: 100, unitVolume: 0.00025, radius: 0.02 } as const;
/** Mass of the water a particle stands for, in kilograms (1000 kg/m³). */
export const PARTICLE_MASS = WATER.unitVolume * 1000;

/** The reservoir above the wheel, the flume from its gate to the wheel, and the tail race below. */
export const UPPER_TANK: BoxXZ = { x0: -0.86, x1: -0.4, z0: -0.2, z1: 0.2, floorY: 1.45 };
export const TAIL_TANK: BoxXZ = { x0: -0.15, x1: 0.7, z0: -0.24, z1: 0.24, floorY: 0.03 };
export const WALL = { thickness: 0.015, upperHeight: 0.2, tailHeight: 0.17 } as const;
export const BASE = { halfWidth: 0.89, halfDepth: 0.5, thickness: 0.02 } as const;

/** The gate, and the flume path: from the reservoir's outlet to the lip above the wheel. */
export const FLUME = {
  outlet: { x: UPPER_TANK.x1, y: UPPER_TANK.floorY + 0.03, z: 0 },
  lip: { x: WHEEL.cx - 0.02, y: WHEEL.cy + WHEEL.rimRadius + 0.1, z: 0 },
  /** Half the width of the flume's channel. */
  halfWidth: 0.11,
  /** Seconds a particle takes along the flume. */
  seconds: 0.4,
  /** Sideways speed at the lip, in m/s: it puts the stream on the descending side of the top of the wheel. */
  lipSpeed: 0.9,
  /** Particles per second through a fully open gate. */
  maxRate: 8,
} as const;

/** The return pipe from the tail race back up to the reservoir. */
export const PIPE_Z = -0.4;
export const PIPE: readonly Vec3[] = [
  { x: 0.64, y: 0.05, z: TAIL_TANK.z0 },
  { x: 0.78, y: 0.05, z: PIPE_Z },
  { x: 0.78, y: 1.75, z: PIPE_Z },
  { x: -0.63, y: 1.75, z: PIPE_Z },
  { x: -0.63, y: 1.75, z: -0.1 },
];
export const PIPE_SECONDS = 1.5;
/** The tail race drains into the pipe as a linear reservoir with this time constant, in seconds. */
export const DRAIN_SECONDS = 2;

/** Radius of the cam drum between lobes. */
export const CAM_BASE_RADIUS = 0.07;
/** Thickness of the helve (its height). */
export const HELVE_THICKNESS = 0.03;

/** The trip hammer: a helve pivoted at one end, lifted by the cam drum under it and let fall onto the anvil. */
export const HAMMER = {
  /** Z position of the cam drum, the helve and the anvil. */
  z: 0.44,
  /** Pivot of the helve. */
  pivot: { x: WHEEL.cx - 0.5, y: WHEEL.cy + CAM_BASE_RADIUS + HELVE_THICKNESS / 2 },
  /** Distance from the pivot to the point above the axle where the cam lifts the helve. */
  liftArm: 0.5,
  /** Distance from the pivot to the middle of the head's face. */
  headArm: 0.95,
  /** Largest lift of the helve at the cam, in metres. */
  maxLift: 0.1,
  /** How fast the unsupported helve accelerates downward, in rad/s². Independent of its mass. */
  fallAcceleration: 14,
  /** Distance from the pivot to the helve's centre of mass. */
  centreArm: 0.45,
  /** The head's size. */
  headSize: { x: 0.13, y: 0.14, z: 0.1 },
  /** Thickness of the helve across (z). */
  helveWidth: 0.05,
} as const;
/** Largest angle of the helve above the anvil. */
export const HAMMER_MAX_ANGLE = HAMMER.maxLift / HAMMER.liftArm;
/** The share of each lobe's period over which the cam lifts: the rest is the drop and the dwell on the anvil. */
export const CAM_RISE = 0.6;
export const LOBES = { min: 2, max: 5, initial: 4 } as const;
export const GATE = { min: 0, max: 1, initial: 0.6 } as const;
export const HAMMER_MASS = { min: 1, max: 5, initial: 2.5 } as const;

/** Where the cam's lift of the helve is at lobe phase `u` (0-1 through the lobe's period), in radians of helve. */
export function camAngle(u: number): number {
  return u < CAM_RISE ? (HAMMER_MAX_ANGLE * u) / CAM_RISE : 0;
}

/** The point a fraction `f` (0-1) of the way along the return pipe, by length. */
export function pipePoint(f: number): Vec3 {
  let total = 0;
  const lengths: number[] = [];
  for (let k = 1; k < PIPE.length; k++) {
    const a = PIPE[k - 1] as Vec3;
    const b = PIPE[k] as Vec3;
    const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    lengths.push(length);
    total += length;
  }
  let at = Math.min(1, Math.max(0, f)) * total;
  for (let k = 0; k < lengths.length; k++) {
    const length = lengths[k] as number;
    if (at <= length || k === lengths.length - 1) {
      const a = PIPE[k] as Vec3;
      const b = PIPE[k + 1] as Vec3;
      const t = Math.min(1, at / length);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
    }
    at -= length;
  }
  return PIPE[PIPE.length - 1] as Vec3;
}
