import { Matrix4, Quaternion, Vector3 } from "three";
import type { Vec3Like } from "../../types";
import { MARBLE } from "../../constants";
import { stageLayout } from "../../layout";

/**
 * M20 Domino trigger: where everything stands. Coordinates are metres, x east, z south, y up, inside the stage's volume
 * in `src/marble/layout.ts`.
 *
 * The marble comes in heading east and is stopped by the entry gate, so that every marble starts the run from rest. Let go,
 * it turns north and runs onto a flat wooden bed. Beside the bed, at 45 degrees to the track, stands the first of twenty
 * dominoes in a row that runs north-east across a wooden deck. The marble's side touches the first domino as it rolls
 * past and tips it; the row falls. The marble runs on down the rail and is stopped by the hold gate until the last domino
 * has fallen; the hold gate then drops. It is stopped once more by the meter gate, which lets it go for the last short run
 * to the exit port. While the marble runs on, the row stands up again. The entry gate lets the next marble go as soon as
 * this one has passed the first domino: it takes longer to get there than the row takes to stand.
 */

const layout = stageLayout("M20");
export const ENTRY = layout.entry.position;
export const EXIT = layout.exit.position;

/** x of the north-running part of the track: the exit port's x. */
export const TRACK_X = EXIT.x;
const BEND_RADIUS = 0.25;
const BEND_STEPS = 18;
const BEND_BANK = -0.25;
/** The rail is level for this long next to each port (m). */
const PORT_FLAT = 0.03;
/** The rail runs from the bend to here (z), then the bed takes over. */
export const BED_START_Z = 0.85;
export const BED_END_Z = 0.65;
export const HOLD_GATE_Z = 0.4;
export const METER_GATE_Z = 0.15;
const ENTRY_GATE_X = -2.94;

/** Slopes (drop per metre run) of the stretches of rail. */
const SLOPE = { east: 0.4, bend: 0.03, approach: 0.03 } as const;
/** Slope of the rail where a gate stops a marble, and the spacing of the sample points of the descent (m). */
const GATE_SLOPE = 0.2;
const DESCENT_STEP = 0.025;

const step = (from: Vec3Like, to: Vec3Like, slope: number): Vec3Like => {
  const run = Math.hypot(to.x - from.x, to.z - from.z);
  return { x: to.x, y: from.y - slope * run, z: to.z };
};

function chain(start: Vec3Like, legs: readonly { x: number; z: number; slope: number }[]): Vec3Like[] {
  const out = [start];
  for (const leg of legs) out.push(step(out[out.length - 1] as Vec3Like, { x: leg.x, y: 0, z: leg.z }, leg.slope));
  return out;
}

const cornerX = TRACK_X - BEND_RADIUS;
const centreZ = ENTRY.z - BEND_RADIUS;
const bend = Array.from({ length: BEND_STEPS }, (_, i) => {
  const a = ((i + 1) / BEND_STEPS) * (Math.PI / 2);
  return { x: cornerX + BEND_RADIUS * Math.sin(a), z: centreZ + BEND_RADIUS * Math.cos(a), slope: SLOPE.bend };
});

/** The rail from the entry port to the bed (the marble's centre line). Level for the first few centimetres, as every port is. */
export const APPROACH: readonly Vec3Like[] = chain({ ...ENTRY }, [
  { x: ENTRY.x + PORT_FLAT, z: ENTRY.z, slope: 0 },
  { x: cornerX, z: ENTRY.z, slope: SLOPE.east },
  ...bend,
  { x: TRACK_X, z: BED_START_Z, slope: SLOPE.approach },
]);

/** Height of the marble's centre on the bed. */
export const BED_Y = (APPROACH[APPROACH.length - 1] as Vec3Like).y;
/** Top of the bed and the deck: the marble rests on it. */
export const DECK_Y = BED_Y - MARBLE.radius;

/**
 * The rail from the bed to the exit port, in three drops, each ending where a gate stops the marble. A marble that is stopped
 * loses all its speed; one that is not gains it from every metre of fall, and a marble much faster than a metre a second
 * is not held by this rail. So the fall is shared: the marble reaches the hold gate, then the meter gate and then the port
 * after about a tenth of a metre of fall each, and starts every drop from rest. The last drop is the smallest, so that the
 * marble leaves at the speed the port standard asks for.
 */
const FINAL_DROP = 0.04;
const DROPS = { hold: 0.115, meter: BED_Y - EXIT.y - FINAL_DROP - 0.115 } as const;

interface Waypoint {
  readonly z: number;
  readonly y: number;
  /** Slope of the rail there (drop per metre run). */
  readonly slope: number;
}

const WAYPOINTS: readonly Waypoint[] = [
  { z: BED_END_Z, y: BED_Y, slope: 0 },
  { z: HOLD_GATE_Z, y: BED_Y - DROPS.hold, slope: GATE_SLOPE },
  { z: METER_GATE_Z, y: BED_Y - DROPS.hold - DROPS.meter, slope: GATE_SLOPE },
  { z: EXIT.z, y: EXIT.y, slope: 0 },
];

/** Cubic Hermite through the waypoints, sampled every DESCENT_STEP: smooth, so no kink throws the marble. */
function descent(): Vec3Like[] {
  const out: Vec3Like[] = [];
  for (let i = 0; i + 1 < WAYPOINTS.length; i++) {
    const a = WAYPOINTS[i] as Waypoint;
    const b = WAYPOINTS[i + 1] as Waypoint;
    const run = a.z - b.z;
    const n = Math.max(1, Math.round(run / DESCENT_STEP));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      const h00 = 2 * t ** 3 - 3 * t ** 2 + 1;
      const h10 = t ** 3 - 2 * t ** 2 + t;
      const h01 = -2 * t ** 3 + 3 * t ** 2;
      const h11 = t ** 3 - t ** 2;
      // y falls as z falls: dy/dz = slope, and the parameter runs against z, so dy/dt = -run * slope.
      const y = h00 * a.y - h10 * run * a.slope + h01 * b.y - h11 * run * b.slope;
      out.push({ x: TRACK_X, y, z: a.z - t * run });
    }
  }
  return out;
}

export const DESCENT: readonly Vec3Like[] = descent();

/** Height of the rail's centre line at `x` on the east leg. */
function eastY(x: number): number {
  for (let i = 0; i + 1 < APPROACH.length; i++) {
    const a = APPROACH[i] as Vec3Like;
    const b = APPROACH[i + 1] as Vec3Like;
    if (x >= a.x && x <= b.x && b.x > a.x) return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  return ENTRY.y;
}

/**
 * Roll of the rail about its direction of travel at each point of the approach (radians): the bend leans into the turn,
 * which lets a marble round it without climbing the outer rod.
 */
export const APPROACH_BANK: readonly number[] = APPROACH.map((_, i) => (i >= 3 && i <= BEND_STEPS + 2 ? BEND_BANK : 0));

/** Every rail the marble rides, in order, with its banking. */
export const RAILS: readonly { path: readonly Vec3Like[]; bank: number | readonly number[] }[] = [
  { path: APPROACH, bank: APPROACH_BANK },
  { path: DESCENT, bank: 0 },
];

/** The dominoes. */
export const DOMINO = {
  count: 20,
  thickness: 0.005,
  width: 0.022,
  height: 0.04,
  /** Distance between neighbours along the row. */
  pitch: 0.025,
  /** The row runs north-east: the direction each domino falls. */
  direction: { x: Math.SQRT1_2, z: -Math.SQRT1_2 },
  /** Wood, kg/m³. */
  density: 700,
  friction: 0.5,
  restitution: 0.1,
  /** Sideways distance from the track's centre line to the first domino's centre. */
  offset: 0.01,
  /** z of the first domino's centre. */
  z: 0.75,
} as const;

/** Rotation of every domino about the vertical axis: its thin axis lies along the row. */
export const DOMINO_YAW = Math.PI / 4;

/** Centres (on the deck) of the dominoes, first to last. */
export const DOMINO_POSITIONS: readonly Vec3Like[] = Array.from({ length: DOMINO.count }, (_, k) => ({
  x: TRACK_X + DOMINO.offset + k * DOMINO.pitch * DOMINO.direction.x,
  y: DECK_Y + DOMINO.height / 2,
  z: DOMINO.z + k * DOMINO.pitch * DOMINO.direction.z,
}));

/** A guard wall: a thin box beside the rail, turned to follow it. */
export interface Guard {
  readonly centre: Vec3Like;
  readonly half: Vec3Like;
  readonly rotation: { readonly x: number; readonly y: number; readonly z: number; readonly w: number };
}

/** Guards stand this far from the rail's centre line, are this thick and this tall (m). */
const GUARD = { offset: MARBLE.radius + 0.004, halfThick: 0.002, halfHeight: 0.02 } as const;

/** The guard walls along segments `from` to `to` of a rail path, on both sides, banked as the rail is. */
export function guardsAlong(path: readonly Vec3Like[], bank: number | readonly number[], from: number, to: number): Guard[] {
  const out: Guard[] = [];
  const roll = (i: number): number => (typeof bank === "number" ? bank : (bank[i] ?? 0));
  for (let i = from; i < to; i++) {
    const a = new Vector3(path[i]?.x, path[i]?.y, path[i]?.z);
    const b = new Vector3(path[i + 1]?.x, path[i + 1]?.y, path[i + 1]?.z);
    const dir = b.clone().sub(a);
    const length = dir.length();
    dir.divideScalar(length);
    const side = new Vector3().crossVectors(new Vector3(0, 1, 0), dir).normalize().applyAxisAngle(dir, (roll(i) + roll(i + 1)) / 2);
    const normal = new Vector3().crossVectors(dir, side).normalize();
    const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(side, normal, dir));
    const mid = a.clone().add(b).multiplyScalar(0.5);
    for (const sign of [-1, 1]) {
      const c = mid.clone().addScaledVector(side, sign * GUARD.offset);
      out.push({
        centre: { x: c.x, y: c.y, z: c.z },
        half: { x: GUARD.halfThick, y: GUARD.halfHeight, z: length / 2 },
        rotation: { x: q.x, y: q.y, z: q.z, w: q.w },
      });
    }
  }
  return out;
}

/**
 * Low walls on both sides of the short run to the bend, where the entry gate stops the marble, and of the descent. They are
 * close enough that a marble cannot leave the rail sideways however it hops, and far enough that it never touches them when it
 * rides the rail as it should. The bend and the bed have none (the bed has its own curb), and the descent's last segments are
 * free so that the exit port is as open as every other.
 */
export const GUARDS: readonly Guard[] = [
  ...guardsAlong(APPROACH, APPROACH_BANK, 1, 2),
  ...guardsAlong(DESCENT, 0, 0, DESCENT.length - 3),
];

/** A wooden box standing in the stage: `centre`, half extents and yaw. */
export interface Slab {
  readonly centre: Vec3Like;
  readonly half: Vec3Like;
  readonly yaw: number;
}

const rowEnd = DOMINO_POSITIONS[DOMINO.count - 1] as Vec3Like;
const rowStart = DOMINO_POSITIONS[0] as Vec3Like;
const SLAB = 0.01;
const bedHalf = 0.03;

/** The bed under the marble beside the first domino, and the deck under the row. All with their top at DECK_Y. */
export const SLABS: readonly Slab[] = [
  {
    centre: { x: TRACK_X, y: DECK_Y - SLAB / 2, z: (BED_START_Z + BED_END_Z) / 2 },
    half: { x: bedHalf, y: SLAB / 2, z: (BED_START_Z - BED_END_Z) / 2 },
    yaw: 0,
  },
  {
    centre: { x: (rowStart.x + rowEnd.x) / 2, y: DECK_Y - SLAB / 2, z: (rowStart.z + rowEnd.z) / 2 },
    half: { x: Math.hypot(rowEnd.x - rowStart.x, rowEnd.z - rowStart.z) / 2 + 0.04, y: SLAB / 2, z: 0.03 },
    yaw: DOMINO_YAW,
  },
];

/** A low curb on the west side of the bed so a marble pushed sideways by the first domino stays on the track. */
export const CURB: Slab = {
  centre: { x: TRACK_X - MARBLE.radius - 0.0015 - 0.004, y: DECK_Y + 0.015, z: (BED_START_Z + BED_END_Z) / 2 },
  half: { x: 0.004, y: 0.015, z: (BED_START_Z - BED_END_Z) / 2 },
  yaw: 0,
};

/** The gates: a post that rises between the rods across the rail and sinks below them to let the marble by. */
export interface GatePlan {
  readonly name: "entry" | "hold" | "meter";
  /** The marble's centre line point the post stands at, and the direction of travel there. */
  readonly at: Vec3Like;
  readonly heading: number;
}

export const GATE = { halfWidth: 0.004, halfThick: 0.003, height: 0.045, travel: 0.045, top: MARBLE.radius + 0.01 } as const;

export const ENTRY_GATE: GatePlan = { name: "entry", at: { x: ENTRY_GATE_X, y: eastY(ENTRY_GATE_X), z: ENTRY.z }, heading: 0 };
const gateAt = (z: number): Vec3Like => {
  const p = DESCENT.reduce((best, q) => (Math.abs(q.z - z) < Math.abs(best.z - z) ? q : best));
  return { x: TRACK_X, y: p.y, z };
};

export const HOLD_GATE: GatePlan = { name: "hold", at: gateAt(HOLD_GATE_Z), heading: -Math.PI / 2 };
export const METER_GATE: GatePlan = { name: "meter", at: gateAt(METER_GATE_Z), heading: -Math.PI / 2 };
