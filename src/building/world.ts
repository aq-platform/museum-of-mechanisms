/**
 * The collision world: what the visitor can stand on and what blocks them. Pure geometry from `layout.ts`,
 * so it runs in Node without a renderer. The model is 2.5D: obstacles are footprints with a height range,
 * and walkable surfaces are footprints with a height function (the floor, the mezzanine, the stairs).
 */
import {
  CAMERA,
  DOOR,
  HALLS,
  HALL_HEIGHT,
  LOBBY,
  MACHINE,
  MEZZANINE,
  PLINTHS,
  ROTUNDA,
  ROTUNDA_OPENINGS,
  STAIRCASES,
  hallToWorld,
  worldToHall,
} from "../layout";
import type { Hall, Point2, Staircase } from "../layout";

/** The visitor's body. */
export const BODY = {
  /** Horizontal radius. Smaller than the 0.3 m camera clearance the layout leaves around plinths and walls. */
  radius: 0.28,
  /** Height of the head above the feet. */
  height: 1.8,
  eyeHeight: CAMERA.eyeHeight,
  /** The highest step the visitor walks up without jumping. */
  stepUp: 0.45,
  /** The furthest the visitor follows the ground down before they are falling instead. */
  stepDown: 0.5,
} as const;

/** Wall thickness. Walls hug the hall rectangles from outside, so the inner face is the layout edge. */
export const WALL_THICKNESS = 0.4;
/** Centreline radius of the rotunda wall: its inner face is `ROTUNDA.radius`. */
export const ROTUNDA_WALL_RADIUS = ROTUNDA.radius + WALL_THICKNESS / 2;
export const RAILING_HEIGHT = MEZZANINE.railingHeight;
/** Half-thickness of railings and stair sides. */
export const RAIL_RADIUS = 0.05;
/** Height of the tallest thing the stairs' sides block. */
const STAIR_SIDE_TOP = MEZZANINE.height + RAILING_HEIGHT;

interface ObstacleBase {
  /** Blocks anyone whose body overlaps `yMin` to `yMax` (metres above the ground). */
  readonly yMin: number;
  readonly yMax: number;
  readonly label: string;
}

/** A thick line segment (or a disc when both ends coincide). Walls, railings and the machine volume. */
export interface Capsule extends ObstacleBase {
  readonly kind: "capsule";
  readonly a: Point2;
  readonly b: Point2;
  /** Half the thickness. */
  readonly radius: number;
}

/** A rectangle, in the plinth's frame. */
export interface OrientedBox extends ObstacleBase {
  readonly kind: "box";
  readonly x: number;
  readonly z: number;
  /** Rotation of the box's frame: its `depth` axis is (cos yaw, sin yaw). */
  readonly yaw: number;
  readonly halfDepth: number;
  readonly halfWidth: number;
}

export type Obstacle = Capsule | OrientedBox;

/** Something to stand on. */
export interface Surface {
  readonly label: string;
  contains(x: number, z: number): boolean;
  heightAt(x: number, z: number): number;
}

const CELL = 4;

function cellKey(cx: number, cz: number): number {
  return (cx + 4096) * 8192 + (cz + 4096);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Where a body of `radius` centred at (x, z) must move to stop penetrating `o`, or null when it is clear. */
export function pushOut(o: Obstacle, x: number, z: number, radius: number): Point2 | null {
  if (o.kind === "capsule") {
    const abx = o.b.x - o.a.x;
    const abz = o.b.z - o.a.z;
    const len2 = abx * abx + abz * abz;
    const t = len2 === 0 ? 0 : clamp(((x - o.a.x) * abx + (z - o.a.z) * abz) / len2, 0, 1);
    const cx = o.a.x + abx * t;
    const cz = o.a.z + abz * t;
    const dx = x - cx;
    const dz = z - cz;
    const d = Math.hypot(dx, dz);
    const min = radius + o.radius;
    if (d >= min) return null;
    if (d > 1e-9) return { x: cx + (dx / d) * min, z: cz + (dz / d) * min };
    const len = Math.sqrt(len2);
    return len === 0 ? { x: cx + min, z: cz } : { x: cx - (abz / len) * min, z: cz + (abx / len) * min };
  }
  const c = Math.cos(o.yaw);
  const s = Math.sin(o.yaw);
  const dx = x - o.x;
  const dz = z - o.z;
  const u = dx * c + dz * s;
  const v = -dx * s + dz * c;
  const cu = clamp(u, -o.halfDepth, o.halfDepth);
  const cv = clamp(v, -o.halfWidth, o.halfWidth);
  let nu = u;
  let nv = v;
  const du = u - cu;
  const dv = v - cv;
  const d = Math.hypot(du, dv);
  if (d > 0) {
    if (d >= radius) return null;
    nu = cu + (du / d) * radius;
    nv = cv + (dv / d) * radius;
  } else if (o.halfDepth - Math.abs(u) < o.halfWidth - Math.abs(v)) {
    nu = (u < 0 ? -1 : 1) * (o.halfDepth + radius);
  } else {
    nv = (v < 0 ? -1 : 1) * (o.halfWidth + radius);
  }
  return { x: o.x + nu * c - nv * s, z: o.z + nu * s + nv * c };
}

export function blocksAt(o: Obstacle, feetY: number): boolean {
  return o.yMax > feetY + BODY.stepUp && o.yMin < feetY + BODY.height;
}

/** The stairs' plan: a rectangle that runs from the foot to the head. */
export interface StairPlan {
  readonly stair: Staircase;
  /** Unit direction from foot to head. */
  readonly dir: Point2;
  /** Unit normal, to the left of `dir`. */
  readonly normal: Point2;
  readonly run: number;
}

export function stairPlan(stair: Staircase): StairPlan {
  const run = Math.hypot(stair.to.x - stair.from.x, stair.to.z - stair.from.z);
  const dir = { x: (stair.to.x - stair.from.x) / run, z: (stair.to.z - stair.from.z) / run };
  return { stair, dir, normal: { x: -dir.z, z: dir.x }, run };
}

/** Position along (t, 0 to 1 foot to head) and across (lateral, metres from the centreline) a staircase. */
export function stairCoords(plan: StairPlan, x: number, z: number): { t: number; lateral: number } {
  const dx = x - plan.stair.from.x;
  const dz = z - plan.stair.from.z;
  return { t: (dx * plan.dir.x + dz * plan.dir.z) / plan.run, lateral: dx * plan.normal.x + dz * plan.normal.z };
}

export const STAIR_PLANS: readonly StairPlan[] = STAIRCASES.map(stairPlan);

function onStairs(plan: StairPlan, x: number, z: number): boolean {
  const { t, lateral } = stairCoords(plan, x, z);
  return t >= 0 && t <= 1 && Math.abs(lateral) <= plan.stair.width / 2;
}

const SPACES: readonly Hall[] = [LOBBY, ...HALLS];

/** True when (x, z) is on the ground floor of the building: the rotunda disc or any hall or the lobby. */
export function insideBuilding(x: number, z: number, margin = 0): boolean {
  if (Math.hypot(x, z) <= ROTUNDA.radius - margin) return true;
  return SPACES.some((h) => {
    const { u, v } = worldToHall(h, { x, z });
    return u >= h.uMin + margin && u <= h.uMax - margin && Math.abs(v) <= h.halfWidth - margin;
  });
}

const deg = (d: number): number => (d * Math.PI) / 180;
const WALL_STEP = deg(4);

function wall(a: Point2, b: Point2, yMin: number, yMax: number, label: string, radius = WALL_THICKNESS / 2): Capsule {
  return { kind: "capsule", a, b, radius, yMin, yMax, label };
}

function polar(radius: number, angle: number): Point2 {
  return { x: radius * Math.cos(angle), z: radius * Math.sin(angle) };
}

/** Half the angle a doorway covers on the rotunda wall's centreline. */
export const DOOR_HALF_ANGLE = Math.asin(DOOR.width / 2 / ROTUNDA_WALL_RADIUS);

/** The doorway angles, ascending in [0, 2π). */
export const DOOR_ANGLES: readonly number[] = ROTUNDA_OPENINGS.map((a) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).sort(
  (a, b) => a - b,
);

function rotundaWalls(): Obstacle[] {
  const out: Obstacle[] = [];
  DOOR_ANGLES.forEach((door, i) => {
    const next = i === DOOR_ANGLES.length - 1 ? (DOOR_ANGLES[0] as number) + 2 * Math.PI : (DOOR_ANGLES[i + 1] as number);
    const from = door + DOOR_HALF_ANGLE;
    const to = next - DOOR_HALF_ANGLE;
    const n = Math.ceil((to - from) / WALL_STEP);
    for (let k = 0; k < n; k++) {
      const a0 = from + ((to - from) * k) / n;
      const a1 = from + ((to - from) * (k + 1)) / n;
      out.push(wall(polar(ROTUNDA_WALL_RADIUS, a0), polar(ROTUNDA_WALL_RADIUS, a1), 0, ROTUNDA.wallHeight, "rotunda wall"));
    }
    // The lintel over the doorway blocks anyone on the mezzanine, but not anyone on the floor.
    out.push(
      wall(
        polar(ROTUNDA_WALL_RADIUS, door - DOOR_HALF_ANGLE),
        polar(ROTUNDA_WALL_RADIUS, door + DOOR_HALF_ANGLE),
        DOOR.height,
        ROTUNDA.wallHeight,
        "door lintel",
      ),
    );
  });
  return out;
}

function hallWalls(h: Hall): Obstacle[] {
  const edge = h.halfWidth + WALL_THICKNESS / 2;
  const startU = Math.sqrt(ROTUNDA_WALL_RADIUS ** 2 - edge ** 2) - 0.1;
  const label = `${h.id} wall`;
  const w = (u0: number, v0: number, u1: number, v1: number): Obstacle =>
    wall(hallToWorld(h, u0, v0), hallToWorld(h, u1, v1), 0, HALL_HEIGHT, label);
  const endU = h.uMax + WALL_THICKNESS / 2;
  return [w(startU, -edge, endU, -edge), w(startU, edge, endU, edge), w(endU, -edge, endU, edge)];
}

function mezzanineRails(): Obstacle[] {
  const out: Obstacle[] = [];
  const r = MEZZANINE.railingRadius + RAIL_RADIUS;
  const n = Math.round((2 * Math.PI) / WALL_STEP);
  const top = MEZZANINE.height + RAILING_HEIGHT;
  for (let k = 0; k < n; k++) {
    const a0 = (2 * Math.PI * k) / n;
    const a1 = (2 * Math.PI * (k + 1)) / n;
    out.push(wall(polar(r, a0), polar(r, a1), MEZZANINE.height, top, "mezzanine railing", RAIL_RADIUS));
  }
  return out;
}

/** Offset of a stair side's centreline from the staircase centreline: just outside the walked width. */
export function stairSideOffset(stair: Staircase): number {
  return stair.width / 2 + RAIL_RADIUS;
}

function stairWalls(plan: StairPlan): Obstacle[] {
  const { stair, normal, dir } = plan;
  const off = stairSideOffset(stair);
  const at = (base: Point2, side: number, along = 0): Point2 => ({
    x: base.x + normal.x * off * side + dir.x * along,
    z: base.z + normal.z * off * side + dir.z * along,
  });
  const out: Obstacle[] = [];
  for (const side of [-1, 1]) {
    out.push(wall(at(stair.from, side), at(stair.to, side), 0, STAIR_SIDE_TOP, `${stair.id} side`, RAIL_RADIUS));
  }
  // The stairwell in the balcony floor is open at the foot: a railing stops anyone on the mezzanine falling in.
  out.push(wall(at(stair.from, -1, -RAIL_RADIUS), at(stair.from, 1, -RAIL_RADIUS), MEZZANINE.height, STAIR_SIDE_TOP, `${stair.id} stairwell`, RAIL_RADIUS));
  return out;
}

function plinthBoxes(): Obstacle[] {
  return PLINTHS.map((p) => ({
    kind: "box" as const,
    x: p.x,
    z: p.z,
    yaw: p.yaw,
    halfDepth: Math.max(p.plinth.depth, p.sizeLimit.assembled.depth) / 2,
    halfWidth: Math.max(p.plinth.width, p.sizeLimit.assembled.width) / 2,
    yMin: 0,
    yMax: p.plinth.height + p.sizeLimit.assembled.height,
    label: p.id,
  }));
}

/** The reserved volume for the marble machine. */
function machineVolume(): Obstacle {
  const centre = { x: MACHINE.x, z: MACHINE.z };
  return wall(centre, centre, 0, MACHINE.height, "marble machine volume", MACHINE.radius);
}

function surfaces(): Surface[] {
  const ground: Surface = { label: "floor", contains: (x, z) => insideBuilding(x, z), heightAt: () => 0 };
  const mezzanine: Surface = {
    label: "mezzanine",
    contains: (x, z) => {
      const r = Math.hypot(x, z);
      return r >= MEZZANINE.railingRadius && r <= MEZZANINE.outerRadius && !STAIR_PLANS.some((p) => onStairs(p, x, z));
    },
    heightAt: () => MEZZANINE.height,
  };
  const ramps: Surface[] = STAIR_PLANS.map((plan) => ({
    label: plan.stair.id,
    contains: (x, z) => onStairs(plan, x, z),
    heightAt: (x, z) => clamp(stairCoords(plan, x, z).t, 0, 1) * plan.stair.rise,
  }));
  return [ground, mezzanine, ...ramps];
}

/** Everything the visitor can bump into or stand on. */
export class World {
  private readonly cells = new Map<number, Obstacle[]>();
  private readonly all: Obstacle[] = [];
  private readonly floors: Surface[];

  constructor(obstacles: readonly Obstacle[], floors: readonly Surface[]) {
    this.floors = [...floors];
    for (const o of obstacles) this.add(o);
  }

  get obstacles(): readonly Obstacle[] {
    return this.all;
  }

  get surfaces(): readonly Surface[] {
    return this.floors;
  }

  add(o: Obstacle): void {
    this.all.push(o);
    const pad = BODY.radius + 0.1;
    let x0: number;
    let x1: number;
    let z0: number;
    let z1: number;
    if (o.kind === "capsule") {
      x0 = Math.min(o.a.x, o.b.x) - o.radius;
      x1 = Math.max(o.a.x, o.b.x) + o.radius;
      z0 = Math.min(o.a.z, o.b.z) - o.radius;
      z1 = Math.max(o.a.z, o.b.z) + o.radius;
    } else {
      const r = Math.hypot(o.halfDepth, o.halfWidth);
      x0 = o.x - r;
      x1 = o.x + r;
      z0 = o.z - r;
      z1 = o.z + r;
    }
    for (let cx = Math.floor((x0 - pad) / CELL); cx <= Math.floor((x1 + pad) / CELL); cx++) {
      for (let cz = Math.floor((z0 - pad) / CELL); cz <= Math.floor((z1 + pad) / CELL); cz++) {
        const key = cellKey(cx, cz);
        const list = this.cells.get(key);
        if (list === undefined) this.cells.set(key, [o]);
        else list.push(o);
      }
    }
  }

  /** Obstacles whose neighbourhood includes (x, z). */
  near(x: number, z: number): readonly Obstacle[] {
    return this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
  }

  /** The highest surface at (x, z) that a body whose feet are at `feetY` can step onto, or null. */
  support(x: number, z: number, feetY: number): number | null {
    let best: number | null = null;
    for (const s of this.floors) {
      if (!s.contains(x, z)) continue;
      const h = s.heightAt(x, z);
      if (h <= feetY + BODY.stepUp + 1e-6 && (best === null || h > best)) best = h;
    }
    return best;
  }

  /** Moves a body at (x, z) out of every obstacle that blocks it at `feetY`. */
  resolve(x: number, z: number, feetY: number, radius: number = BODY.radius): Point2 {
    let px = x;
    let pz = z;
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const o of this.near(px, pz)) {
        if (!blocksAt(o, feetY)) continue;
        const p = pushOut(o, px, pz, radius);
        if (p === null) continue;
        px = p.x;
        pz = p.z;
        moved = true;
      }
      if (!moved) break;
    }
    return { x: px, z: pz };
  }

  /** True when a body of `radius` at (x, z) overlaps an obstacle. */
  blocked(x: number, z: number, feetY: number, radius: number = BODY.radius): boolean {
    for (const o of this.near(x, z)) {
      if (blocksAt(o, feetY) && pushOut(o, x, z, radius) !== null) return true;
    }
    return false;
  }

  /** The nearest point to (x, z) that is on the ground floor and `margin` inside every wall. */
  clampInside(x: number, z: number, margin: number = BODY.radius + 0.05): Point2 {
    if (insideBuilding(x, z, margin)) return { x, z };
    let best: Point2 = { x: 0, z: 0 };
    let bestD = Infinity;
    const consider = (p: Point2): void => {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    };
    const r = Math.hypot(x, z);
    const limit = ROTUNDA.radius - margin;
    consider(r === 0 ? { x: 0, z: 0 } : { x: (x / r) * Math.min(r, limit), z: (z / r) * Math.min(r, limit) });
    for (const h of SPACES) {
      const { u, v } = worldToHall(h, { x, z });
      const cu = clamp(u, h.uMin + margin, h.uMax - margin);
      const cv = clamp(v, -h.halfWidth + margin, h.halfWidth - margin);
      consider(hallToWorld(h, cu, cv));
    }
    return best;
  }

  /**
   * True when a body of `radius` can walk the straight line from a to b: it never touches an obstacle and
   * always has a floor to follow, within a step, from `a.y` to `b.y`.
   */
  segmentWalkable(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, radius = BODY.radius - 0.03): boolean {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / 0.2));
    let y = a.y;
    for (let i = 0; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n;
      const z = a.z + ((b.z - a.z) * i) / n;
      const h = this.support(x, z, y);
      if (h === null || Math.abs(h - y) > BODY.stepUp) return false;
      y = h;
      if (this.blocked(x, z, y, radius)) return false;
    }
    return Math.abs(y - b.y) <= BODY.stepUp;
  }
}

export function buildWorld(): World {
  const obstacles: Obstacle[] = [
    ...rotundaWalls(),
    ...[LOBBY, ...HALLS].flatMap(hallWalls),
    ...mezzanineRails(),
    ...STAIR_PLANS.flatMap(stairWalls),
    ...plinthBoxes(),
    machineVolume(),
  ];
  return new World(obstacles, surfaces());
}

let shared: World | undefined;

/** The one world for the museum, built the first time it is needed. */
export function getWorld(): World {
  shared ??= buildWorld();
  return shared;
}
