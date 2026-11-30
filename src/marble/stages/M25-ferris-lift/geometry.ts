import { Matrix4, Quaternion, Vector3 } from "three";
import { MARBLE } from "../../constants";
import { stageLayout } from "../../layout";
import type { Box3, Port, Vec3Like } from "../../types";
import { arcLineArc } from "./plan";
import type { PlanPoint, PlanPose } from "./plan";

/**
 * The shape of the Ferris lift (M25). The wheel stands in a vertical plane that is turned `PSI` from the machine's x axis,
 * so that its gondola cradles, which are short pieces of the standard rail, lie along `AXIS` and a marble rolls into the
 * one at the bottom and out of the one at the top. Rails carry marbles from the entry port to the bottom cradle and from the
 * top cradle to the exit port. Coordinates are metres, as everywhere.
 */

const layout = stageLayout("M25");
export const ENTRY: Port = layout.entry;
export const EXIT: Port = layout.exit;
export const VOLUMES: readonly Box3[] = layout.volumes;

const deg = (d: number): number => (d * Math.PI) / 180;

/** The turn of the wheel's axis from the x axis, about the vertical (radians). */
export const PSI = deg(35);
/** The direction of the wheel's axis, the direction a marble rolls through a cradle. */
export const AXIS = new Vector3(Math.cos(PSI), 0, Math.sin(PSI));
/** The horizontal direction in the wheel's plane. */
export const SIDE = new Vector3(-Math.sin(PSI), 0, Math.cos(PSI));
export const UP = new Vector3(0, 1, 0);
/** Turns local x into AXIS and local z into SIDE. */
export const YAW = new Quaternion().setFromAxisAngle(UP, -PSI);

export const GONDOLAS = 4;
/** One index of the wheel turns it by this angle. */
export const PITCH = (2 * Math.PI) / GONDOLAS;

export const WHEEL = {
  /** The axis of the wheel in plan; the cradles circle around it. */
  x: 0.75,
  z: -3.05,
  /** Radius of the circle a cradle follows: the lift is twice this. */
  radius: 1.12,
  /** Height of the marble line of a cradle at the bottom of its circle. */
  bottom: 3.58,
  /** How far a cradle hangs below the pivot on the rim. */
  hang: 0.08,
} as const;

/** Height of the axis of the circle the cradles follow. */
const CIRCLE_Y = WHEEL.bottom + WHEEL.radius;
/** Height of the hub and the rim: the pivots of the gondolas are on it. */
export const HUB_Y = CIRCLE_Y + WHEEL.hang;

export const SLOPE = deg(3);
export const TIP_MAX = deg(3.5);

export const CRADLE = {
  /** Length of the rail piece. */
  length: 0.22,
  /** Where the stop pin stands along the piece, from its centre. */
  stopX: 0.085,
} as const;

/**
 * The bars that stop a marble, at the gate and in each cradle (half extents). A bar lies across the rail at the height of the
 * marble's equator, so that a marble with a little sideways play meets it face on, and lifts clear above the marble to let it by.
 */
export const PIN = {
  half: { x: 0.003, y: 0.004, z: 0.0145 },
  /** Height of the centre of a closed bar above the marble's centre line. */
  centre: 0.006,
  /** How far a bar lifts to open. */
  lift: 0.03,
  clearance: 0.0005,
} as const;

/** A marble resting against a bar at `x` has its centre this far before it. */
export const PIN_STANDOFF = PIN.half.x + PIN.clearance + MARBLE.radius;

/** The direction of the rail inside a cradle, pointing down the slope. */
export const RAIL_DIR = new Vector3(Math.cos(SLOPE), -Math.sin(SLOPE), 0).applyQuaternion(YAW);

/** Local height of the marble line of the cradle rail at `x` along the piece. */
export const railY = (x: number): number => -x * Math.tan(SLOPE);

/** Height of the top of the cradle floor relative to the marble line (m). */
const FLOOR_TOP = -0.0135;

/** The cradle rail in the cradle's own frame: the marble's centre line. */
export const CRADLE_PATH: readonly Vec3Like[] = [
  { x: -CRADLE.length / 2, y: railY(-CRADLE.length / 2), z: 0 },
  { x: CRADLE.length / 2, y: railY(CRADLE.length / 2), z: 0 },
];

/** A box: centre, orientation and half extents. */
export interface Piece {
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly half: Vec3Like;
}

export interface Pose {
  readonly position: Vector3;
  readonly rotation: Quaternion;
}

const EAST_END = new Vector3(CRADLE.length / 2, railY(CRADLE.length / 2), 0);

/**
 * Where the cradle at wheel angle `phi` (0 at the bottom, a half turn at the top) is. `tip` (0-1) tilts it about its east end,
 * which stays put, so that the marble rolls out. Returns the pose of the cradle's own frame.
 */
export function cradlePose(phi: number, tip: number): Pose {
  const centre = new Vector3(
    WHEEL.x + SIDE.x * WHEEL.radius * Math.sin(phi),
    CIRCLE_Y - WHEEL.radius * Math.cos(phi),
    WHEEL.z + SIDE.z * WHEEL.radius * Math.sin(phi),
  );
  const flat = EAST_END.clone().applyQuaternion(YAW);
  const rotation = YAW.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -TIP_MAX * tip));
  const position = centre.add(flat).sub(EAST_END.clone().applyQuaternion(rotation));
  return { position, rotation };
}

/** A point given in a pose's own frame, in the world. */
export function toWorld(pose: Pose, local: Vec3Like): Vector3 {
  return new Vector3(local.x, local.y, local.z).applyQuaternion(pose.rotation).add(pose.position);
}

/** The point a marble sitting against the stop at `phi` rests at, in the cradle frame. */
export const STOP_LOCAL = new Vector3(CRADLE.stopX, railY(CRADLE.stopX) + PIN.centre, 0);

/** The pose of the stop bar of a cradle: closed (0) or lifted (1). */
export function stopPose(cradle: Pose, open: number): Pose {
  const local = STOP_LOCAL.clone().add(new Vector3(0, PIN.lift * open, 0));
  return { position: toWorld(cradle, local), rotation: cradle.rotation };
}

/** A box in a cradle's own frame lying along the rail, tilted with it and turned by `yaw` about the vertical. */
function along(x: number, y: number, z: number, half: Vec3Like, yaw = 0): Piece {
  const rotation = new Quaternion()
    .setFromAxisAngle(UP, yaw)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -SLOPE));
  return { position: new Vector3(x, railY(x) + y, z), rotation, half };
}

/**
 * The solid parts of a cradle besides its two rods, in the cradle's own frame:
 *  - a thick floor, a millimetre below a marble seated on the rods. While the wheel turns the rods move several millimetres a
 *    step; the floor is thick enough that a marble cannot slip between steps through to the other side;
 *  - a low wall each side, a few millimetres wider than a marble, to keep it in the cradle while the wheel turns;
 *  - a funnel at the west end of each wall that guides a marble in.
 */
export function cradleParts(): Piece[] {
  const wall = { x: 0.07, y: 0.012, z: 0.0035 };
  const offset = 0.0195;
  const funnel = { x: -0.06, half: 0.03, flare: deg(15) };
  const out: Piece[] = [along(0, FLOOR_TOP - 0.008, 0, { x: CRADLE.length / 2, y: 0.008, z: 0.016 })];
  for (const side of [-1, 1]) {
    out.push(along(0.04, 0.004, side * offset, wall));
    out.push(along(funnel.x, 0.004, side * (offset + funnel.half * Math.tan(funnel.flare)), { ...wall, x: funnel.half }, side * funnel.flare));
  }
  return out;
}

const cradleBottom = cradlePose(0, 0);
const cradleTop = cradlePose(Math.PI, 0);

/** The ends of the cradle rail at the bottom and top of the wheel, a little way outside it so that rods do not touch. */
const GAP = 0.006;
const entryEnd = toWorld(cradleBottom, CRADLE_PATH[0] as Vec3Like).addScaledVector(RAIL_DIR, -GAP);
const exitStart = toWorld(cradleTop, CRADLE_PATH[1] as Vec3Like).addScaledVector(RAIL_DIR, GAP);

/** Where the gate pin stands on the entry rail, as a distance before the west end of the bottom cradle. */
export const GATE_BEFORE = 0.12;
export const GATE_POINT = entryEnd.clone().addScaledVector(RAIL_DIR, -GATE_BEFORE);
export const GATE_POSE: Pose = {
  position: GATE_POINT.clone().addScaledVector(RAIL_DIR, PIN_STANDOFF).add(new Vector3(0, PIN.centre, 0)),
  rotation: YAW,
};
export const GATE_OPEN_OFFSET = new Vector3(0, PIN.lift, 0);

/** The turning radius of the rails' bends (m). */
const BEND_RADIUS = 0.3;
/** Spacing of the points of a rail (m). */
const STEP = 0.04;
/** Straight rail kept at the port end and next to the cradles (m). */
const LEAD = 0.15;
const RUN_IN = 0.05;
const RUN_OUT = 0.08;
/** Rail that stays level at a port, which every port is (m). */
const LEVEL = 0.06;

export interface Track {
  readonly path: Vec3Like[];
  /** Whether the rail is turning at each point of the path. */
  readonly bent: boolean[];
}

/**
 * The height along a rail `length` long: level for the first `levelStart` and the last `levelEnd`, and between them a cubic that
 * goes from `y0` with slope `m0` to `y1` with slope `m1`.
 */
function height(y0: number, m0: number, y1: number, m1: number, length: number, s: number, levelStart: number, levelEnd: number): number {
  if (s <= levelStart) return y0;
  if (s >= length - levelEnd) return y1;
  const span = length - levelStart - levelEnd;
  const t = (s - levelStart) / span;
  const h00 = 2 * t ** 3 - 3 * t ** 2 + 1;
  const h10 = t ** 3 - 2 * t ** 2 + t;
  const h01 = -2 * t ** 3 + 3 * t ** 2;
  const h11 = t ** 3 - t ** 2;
  return h00 * y0 + h10 * span * m0 + h01 * y1 + h11 * span * m1;
}

const pose = (v: Vector3, heading: number): PlanPose => ({ x: v.x, z: v.z, heading });

/**
 * The rail from `from` to `to` (both on the marble's centre line, with the headings given): straight along the first run, a
 * bend in plan, straight along the last. It falls from the height of `from`, level or sloping at `startSlope` there, to the
 * height of `to` sloping at `endSlope`.
 */
function track(from: Vector3, startHeading: number, startSlope: number, to: Vector3, endHeading: number, endSlope: number, runIn: number, runOut: number, levelStart: number, levelEnd: number): Track {
  const head = (heading: number, run: number): Vector3 => new Vector3(Math.cos(heading), 0, Math.sin(heading)).multiplyScalar(run);
  const a = from.clone().add(head(startHeading, runIn));
  const b = to.clone().sub(head(endHeading, runOut));
  const bend = arcLineArc(pose(a, startHeading), pose(b, endHeading), BEND_RADIUS, STEP);
  const bendEnd = (bend[bend.length - 1] as PlanPoint).s + runIn;
  const total = bendEnd + runOut;
  const onStart = (s: number): PlanPoint => ({ x: from.x + Math.cos(startHeading) * s, z: from.z + Math.sin(startHeading) * s, heading: startHeading, s, curvature: 0 });
  const onEnd = (s: number): PlanPoint => ({ x: to.x - Math.cos(endHeading) * (total - s), z: to.z - Math.sin(endHeading) * (total - s), heading: endHeading, s, curvature: 0 });
  // The level runs at the ends get a point where the rail stops being level.
  const flat: PlanPoint[] = [
    onStart(0),
    ...(levelStart > 0 && levelStart < runIn ? [onStart(levelStart)] : []),
    ...bend.map((p) => ({ ...p, s: p.s + runIn })),
    ...(levelEnd > 0 && levelEnd < runOut ? [onEnd(total - levelEnd)] : []),
    onEnd(total),
  ];
  const length = (flat[flat.length - 1] as PlanPoint).s;
  return {
    path: flat.map((p) => ({ x: p.x, y: height(from.y, startSlope, to.y, endSlope, length, p.s, levelStart, levelEnd), z: p.z })),
    bent: flat.map((p) => p.curvature !== 0),
  };
}

/** The entry rail: the marble's centre line from the entry port to the bottom cradle, level at the port and falling at the slope of the cradle at the end. */
export function entryTrack(): Track {
  const start = new Vector3(ENTRY.position.x, ENTRY.position.y, ENTRY.position.z);
  return track(start, ENTRY.heading, -Math.tan(SLOPE), entryEnd, PSI, -Math.tan(SLOPE), LEAD, GATE_BEFORE + RUN_IN, LEVEL, 0);
}

/** The exit rail: from the top cradle, starting at the slope of the tipped cradle, to the exit port, which it reaches level. */
export function exitTrack(): Track {
  const end = new Vector3(EXIT.position.x, EXIT.position.y, EXIT.position.z);
  return track(exitStart, PSI, -Math.tan(SLOPE + TIP_MAX), end, EXIT.heading, 0, RUN_OUT, LEAD, 0, LEVEL);
}

/** The side walls along a rail. */
const WALL = { offset: 0.0185, half: { y: 0.011, z: 0.002 }, beyond: 5 } as const;

/**
 * The two low walls that run along both sides of a rail through its bends and a little way beyond, a few millimetres wider than
 * a marble, one box to each segment. The rail is a pair of rods and a marble that is a little too fast or a little off line in
 * a bend would climb a rod and be gone; with the walls it scrapes along one instead.
 */
export function walls(track: Track): Piece[] {
  const out: Piece[] = [];
  const { path, bent } = track;
  for (let i = 0; i + 1 < path.length; i++) {
    if (!bent.slice(Math.max(0, i - WALL.beyond), i + 1 + WALL.beyond).includes(true)) continue;
    const a = new Vector3(path[i]?.x, path[i]?.y, path[i]?.z);
    const b = new Vector3(path[i + 1]?.x, path[i + 1]?.y, path[i + 1]?.z);
    const forward = b.clone().sub(a);
    const length = forward.length();
    forward.divideScalar(length);
    // The same frame as the rods of the rail: left of the direction of travel, and the normal above.
    const side = new Vector3().crossVectors(UP, forward).normalize();
    const up = new Vector3().crossVectors(forward, side).normalize();
    const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(forward, up, side.clone().negate()));
    const middle = a.clone().add(b).multiplyScalar(0.5);
    for (const sign of [-1, 1]) {
      out.push({
        position: middle.clone().addScaledVector(side, sign * (WALL.offset + WALL.half.z)),
        rotation,
        half: { x: length / 2, y: WALL.half.y, z: WALL.half.z },
      });
    }
  }
  return out;
}
