import { Vector3 } from "three";
import { MARBLE } from "../../constants";
import { RAIL, RAIL_SEAT } from "../../rail";
import { stageLayout } from "../../layout";
import type { Vec3Like } from "../../types";

/**
 * Where everything of the catapult stands, in metres, inside M21's volume from `src/marble/layout.ts`.
 *
 * The entry rail runs north and ends just short of a cup at the end of a throwing arm; the marble rolls off it and drops
 * into the cup. The arm swings up about a horizontal pivot and throws the marble along `D` (horizontal, north-east) into the
 * net, a tilted tray that funnels to a gate above the exit rail. `U` is horizontal and across the throw, `Y` is up. The
 * arm turns about `Y x D`, so a positive angle swings the cup up and forward.
 */

const layout = stageLayout("M21");
export const ENTRY: Vec3Like = layout.entry.position;
export const EXIT: Vec3Like = layout.exit.position;

export const Y = new Vector3(0, 1, 0);
const heading = Math.atan2(-0.64, 0.77);
export const D = new Vector3(Math.cos(heading), 0, Math.sin(heading));
export const U = new Vector3(D.z, 0, -D.x);
/** Axis of the arm; a positive angle swings the cup up and forward. */
export const AXIS = new Vector3().crossVectors(Y, D).normalize();

/**
 * The arm: the cup sits `ARM_LENGTH` from the pivot, at `COCKED` radians from `D` (measured up from `D` in the vertical
 * plane of the throw) and swings through `SWEEP`, so it leaves 75 degrees above horizontal. These angles and the spring in
 * `index.ts` were set by running the stage until the thrown marble lands in the middle of the net.
 */
export const ARM_LENGTH = 0.45;
export const COCKED = (217 * Math.PI) / 180;
export const SWEEP = (60 * Math.PI) / 180;

/** Where the marble rests in the cup, cocked. */
export const CUP_REST = new Vector3(-2.625, 2.75, -0.46);

/** Unit vectors in the (D, Y) plane: along the arm from the pivot to the cup, and the cup's normal, when cocked. */
export const RADIAL = D.clone().multiplyScalar(Math.cos(COCKED)).addScaledVector(Y, Math.sin(COCKED));
export const NORMAL = D.clone().multiplyScalar(Math.sin(COCKED)).addScaledVector(Y, -Math.cos(COCKED));
export const PIVOT = CUP_REST.clone().addScaledVector(RADIAL, -ARM_LENGTH);

/** The cup is a tray: floor, outer wall, inner lip and side walls; sizes in metres.
 * Its width catches the spread of landings from the full 0.3–0.8 m/s entry range. */
export const CUP = {
  innerReach: 0.085,
  halfWidth: 0.08,
  floor: 0.035,
  wall: 0.003,
  wallHeight: 0.05,
} as const;

/** Point at (`r` along the arm, `n` along the cup normal, `u` across) of the cocked arm, relative to the pivot. */
export function armPoint(r: number, n: number, u: number): Vector3 {
  return RADIAL.clone().multiplyScalar(r).addScaledVector(NORMAL, n).addScaledVector(U, u);
}

/** Centre line of the entry rail: the entry port, a short level run, and a slope to a free end just south of the cup. */
export const ENTRY_RAIL: readonly Vec3Like[] = [
  { x: ENTRY.x, y: ENTRY.y, z: ENTRY.z },
  { x: ENTRY.x, y: ENTRY.y, z: ENTRY.z - 0.06 },
  { x: ENTRY.x, y: 2.85, z: CUP_REST.z + 0.1 },
];

/** The net: a tray tilted toward a funnel that ends at the gate; floor height is the top of the plate. */
export const NET = {
  west: -2.07,
  east: -1.68,
  south: -0.78,
  funnelStart: -1.0,
  gateZ: -1.3,
  throat: 0.02,
  /** Top of the floor at the gate. */
  floorY: EXIT.y + 0.0055,
  /** Slope of the floor, rising toward the south (rad). */
  slope: (7 * Math.PI) / 180,
  wallHeight: 0.09,
  thickness: 0.006,
} as const;

/** Height of the top of the net's floor at `z`. */
export function floorTop(z: number): number {
  return NET.floorY + (z - NET.gateZ) * Math.tan(NET.slope);
}

/** The gate bar across the throat: it stands this high above the floor and drops by `GATE_DROP` to let a marble go. */
export const GATE = { halfWidth: 0.04, halfHeight: 0.02, halfDepth: 0.004, drop: 0.045 } as const;

/** Centre line of the exit rail: from the end of the floor, whose top the rods start level with, down an eased curve, then level to the exit port. */
const RAIL_START_Z = NET.gateZ - 0.012;
/** The curve levels out this far before the exit port, so a marble crosses the port rolling flat and without a kick at a bend. */
const RAIL_LEVEL = 0.05;
const RAIL_STEPS = 8;
/** The fences along the exit rail stop where the rail is this far past the gate. */
export const FENCE_END_Z = NET.gateZ - 0.1;
const railTop = floorTop(RAIL_START_Z) + RAIL_SEAT - RAIL.rodRadius;
export const EXIT_RAIL: readonly Vec3Like[] = [
  ...Array.from({ length: RAIL_STEPS + 1 }, (_, i) => {
    const t = i / RAIL_STEPS;
    const ease = t * t * (3 - 2 * t);
    return { x: EXIT.x, y: railTop + (EXIT.y - railTop) * ease, z: RAIL_START_Z + (EXIT.z + RAIL_LEVEL - RAIL_START_Z) * t };
  }),
  { x: EXIT.x, y: EXIT.y, z: EXIT.z },
];

/** Where a marble rests against the gate (z of its centre). */
export const GATE_REST_Z = NET.gateZ + GATE.halfDepth + MARBLE.radius;
