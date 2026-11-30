/**
 * The museum plan, in metres. x runs east, z runs south, y is up. The rotunda is centred on the origin.
 * Six openings in the rotunda wall, 60 degrees apart, lead to the lobby and the five halls. Each hall is a
 * rectangle that runs outward along its own axis: `u` is distance from the origin along the axis and `v`
 * is distance to the left of it (in the direction (-sin angle, cos angle)).
 */
import { EXHIBITS } from "./catalog";

/** Camera numbers shared by the tour, Inspect and the free-roam view. */
export const CAMERA = {
  fovDeg: 60,
  /** Every plinth has a clear camera arc at least this wide, in degrees. */
  arcMinDeg: 40,
  /** Camera distance from the plinth centre. */
  radiusMin: 2.5,
  radiusMax: 4,
  /** Nothing may be closer than this to the camera. */
  clearance: 0.3,
  eyeHeight: 1.7,
} as const;

export const MACHINE = { x: 0, z: 0, radius: 5, height: 12 } as const;

/** Radius the mezzanine needs between the machine and the wall so the balcony frames the machine. */
export const MIN_ROTUNDA_MARGIN = 12;

export const ROTUNDA = {
  radius: 18,
  wallHeight: 8,
  floorPattern: "compass-star",
} as const;

export const MEZZANINE = {
  /** The railing, which is the balcony's inner edge. */
  railingRadius: 14,
  /** The balcony runs from the railing out to the rotunda wall. */
  outerRadius: ROTUNDA.radius,
  height: 5,
  railingHeight: 1.1,
} as const;

export const DOOR = { width: 6, height: 4.2 } as const;
export const HALL_WIDTH = 16;
export const HALL_HEIGHT = 6;
/** Halls begin inside the rotunda disc so the two spaces join without a gap. */
export const HALL_U_MIN = 16;
export const HALL_U_MAX = 62;
export const LOBBY_U_MAX = 40;

export interface Hall {
  readonly id: string;
  /** Key in src/strings/ui.ts. */
  readonly titleKey: string;
  /** Direction of the hall axis from the origin, in radians: atan2(z, x). */
  readonly angle: number;
  readonly uMin: number;
  readonly uMax: number;
  readonly halfWidth: number;
  /** A floor pattern no other space uses. */
  readonly floorPattern: string;
  /** Dominant wall and accent colours. */
  readonly theme: { readonly wall: number; readonly accent: number };
}

const deg = (d: number): number => (d * Math.PI) / 180;

function hall(id: string, angleDeg: number, floorPattern: string, wall: number, accent: number, uMax = HALL_U_MAX): Hall {
  return {
    id,
    titleKey: `hall.${id}`,
    angle: deg(angleDeg),
    uMin: HALL_U_MIN,
    uMax,
    halfWidth: HALL_WIDTH / 2,
    floorPattern,
    theme: { wall, accent },
  };
}

/** The lobby faces south, so a visitor entering walks north toward the rotunda. */
export const LOBBY: Hall = hall("lobby", 90, "stone-slabs", 0xcfc6b4, 0x8a7f6a, LOBBY_U_MAX);

/** The five halls, clockwise from the west-north-west, in exhibit order (E01-E08, E09-E16, ...). */
export const HALLS: readonly Hall[] = [
  hall("timekeeping", 150, "herringbone-parquet", 0x3a2616, 0xc9a24b),
  hall("gears", 210, "diamond-plate", 0x2f4a3a, 0x9aa5ad),
  hall("linkages", 270, "blueprint-grid", 0xeeeae0, 0x2d5f9a),
  hall("engines", 330, "brick-basketweave", 0x7a3b2a, 0x3b3b3f),
  hall("computation", 30, "ivory-checker", 0x4b3322, 0xe8dfc8),
];

export const ROTUNDA_OPENINGS: readonly number[] = [LOBBY, ...HALLS].map((h) => h.angle);

export interface Point2 {
  readonly x: number;
  readonly z: number;
}

/** World position of hall coordinates (u along the axis, v to the left). */
export function hallToWorld(h: Hall, u: number, v: number): Point2 {
  const c = Math.cos(h.angle);
  const s = Math.sin(h.angle);
  return { x: u * c - v * s, z: u * s + v * c };
}

/** Hall coordinates of a world point. */
export function worldToHall(h: Hall, p: Point2): { u: number; v: number } {
  const c = Math.cos(h.angle);
  const s = Math.sin(h.angle);
  return { u: p.x * c + p.z * s, v: -p.x * s + p.z * c };
}

/** True when `p` is inside the hall rectangle shrunk by `margin` on every side. */
export function insideHall(h: Hall, p: Point2, margin = 0): boolean {
  const { u, v } = worldToHall(h, p);
  return u >= h.uMin + margin && u <= h.uMax - margin && Math.abs(v) <= h.halfWidth - margin;
}

export interface Staircase {
  readonly id: string;
  /** Foot of the stairs, on the rotunda floor. */
  readonly from: Point2;
  /** Head of the stairs, at mezzanine height. */
  readonly to: Point2;
  readonly width: number;
  readonly rise: number;
}

const STAIR_RUN = 8.2;
/**
 * Distance of each staircase's centreline from the origin. The stairs sit toward the wall side of the
 * balcony, so a visitor on the mezzanine can still walk past them between the railing and the stairwell.
 */
const STAIR_CENTRE_RADIUS = 16.4;

function staircase(id: string, angleDeg: number): Staircase {
  const a = deg(angleDeg);
  const mid = STAIR_CENTRE_RADIUS;
  const tx = -Math.sin(a);
  const tz = Math.cos(a);
  const cx = mid * Math.cos(a);
  const cz = mid * Math.sin(a);
  return {
    id,
    from: { x: cx - (tx * STAIR_RUN) / 2, z: cz - (tz * STAIR_RUN) / 2 },
    to: { x: cx + (tx * STAIR_RUN) / 2, z: cz + (tz * STAIR_RUN) / 2 },
    width: 1.6,
    rise: MEZZANINE.height,
  };
}

/** Two staircases climb the rotunda wall between hall openings, and meet the mezzanine. */
export const STAIRCASES: readonly Staircase[] = [staircase("stairs-east", 60), staircase("stairs-west", 240)];

/** An axis-aligned (in the plinth's frame) box: width across the hall, depth along it, height above the plinth top. */
export interface Box {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
}

export interface Plinth {
  readonly id: string;
  readonly hall: string;
  /** Slot in the hall, 0-7. */
  readonly slot: number;
  /** Centre, in world coordinates. */
  readonly x: number;
  readonly z: number;
  /** Hall coordinates of the centre. */
  readonly u: number;
  readonly v: number;
  /** Rotation of the plinth's frame: the hall angle. Plinth width is across the hall, depth along it. */
  readonly yaw: number;
  readonly plinth: { readonly width: number; readonly depth: number; readonly height: number };
  /** The most the exhibit may occupy above the plinth top. Showpieces have a larger exploded box. */
  readonly sizeLimit: { readonly assembled: Box; readonly exploded: Box };
  /** The camera arc: the widest span of directions with a clear view. */
  readonly view: { readonly yaw: number; readonly spanDeg: number; readonly radiusMin: number; readonly radiusMax: number };
}

const PLINTH_HEIGHT = 0.9;
const ROW_V = 4.2;
const COLUMN_U = [25, 34, 43, 52] as const;

interface Sizing {
  plinth: { width: number; depth: number };
  assembled: Box;
  exploded?: Box;
}

const STANDARD_ASSEMBLED: Box = { width: 1.8, height: 2, depth: 1.8 };
const STANDARD_EXPLODED: Box = { width: 3, height: 3, depth: 3 };

/** Exhibits that need more room than the standard plinth. */
const SIZING_OVERRIDES: Readonly<Record<string, Sizing>> = {
  // The orrery's outer planets spread wide.
  E08: { plinth: { width: 2.4, depth: 2.4 }, assembled: { width: 2.8, height: 2.4, depth: 2.8 }, exploded: { width: 3.4, height: 3.2, depth: 3.4 } },
  // The Jansen walker walks a 7 m track.
  E19: { plinth: { width: 2.8, depth: 7.4 }, assembled: { width: 2.4, height: 2.2, depth: 7 }, exploded: { width: 2.8, height: 2.8, depth: 7.2 } },
  // The Hoberman sphere expands to 2.5 times its collapsed size.
  E24: { plinth: { width: 2.4, depth: 2.4 }, assembled: { width: 3, height: 3, depth: 3 } },
  // The locomotive of Walschaerts valve gear travels along its rails.
  E32: { plinth: { width: 2.4, depth: 6.9 }, assembled: { width: 2, height: 2.2, depth: 6.5 }, exploded: { width: 2.8, height: 2.8, depth: 6.8 } },
};

function sizingFor(id: string, showpiece: boolean): { plinth: { width: number; depth: number }; assembled: Box; exploded: Box } {
  const o = SIZING_OVERRIDES[id];
  if (o !== undefined) return { plinth: o.plinth, assembled: o.assembled, exploded: o.exploded ?? o.assembled };
  return {
    plinth: { width: 2, depth: 2 },
    assembled: STANDARD_ASSEMBLED,
    exploded: showpiece ? STANDARD_EXPLODED : STANDARD_ASSEMBLED,
  };
}

interface Rect {
  /** Centre in world coordinates. */
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfWidth: number;
  readonly halfDepth: number;
}

/** The floor area an exhibit may occupy: the union of its plinth and both size limits. */
export function footprint(p: Plinth): Rect {
  return {
    x: p.x,
    z: p.z,
    yaw: p.yaw,
    halfWidth: Math.max(p.plinth.width, p.sizeLimit.assembled.width, p.sizeLimit.exploded.width) / 2,
    halfDepth: Math.max(p.plinth.depth, p.sizeLimit.assembled.depth, p.sizeLimit.exploded.depth) / 2,
  };
}

/** Distance from a world point to a rectangle; 0 inside. */
export function distanceToRect(p: Point2, r: Rect): number {
  const c = Math.cos(r.yaw);
  const s = Math.sin(r.yaw);
  const dx = p.x - r.x;
  const dz = p.z - r.z;
  const u = Math.abs(dx * c + dz * s);
  const v = Math.abs(-dx * s + dz * c);
  return Math.hypot(Math.max(0, u - r.halfDepth), Math.max(0, v - r.halfWidth));
}

interface Draft {
  readonly id: string;
  readonly hall: Hall;
  readonly slot: number;
  readonly x: number;
  readonly z: number;
  readonly u: number;
  readonly v: number;
  readonly plinth: Plinth["plinth"];
  readonly sizeLimit: Plinth["sizeLimit"];
}

const DEGREE_STEP = 1;
const RADIUS_STEP = 0.25;

/** Finds the widest run of directions around a plinth where every camera position is clear. */
function clearArc(d: Draft, all: readonly Rect[], radiusMin: number, radiusMax: number): Plinth["view"] {
  const samples = Math.round(360 / DEGREE_STEP);
  const clear: boolean[] = [];
  for (let i = 0; i < samples; i++) {
    const phi = deg(i * DEGREE_STEP);
    let ok = true;
    for (let r = radiusMin; r <= radiusMax + 1e-9 && ok; r += RADIUS_STEP) {
      const angle = d.hall.angle + phi;
      const p = { x: d.x + r * Math.cos(angle), z: d.z + r * Math.sin(angle) };
      ok = insideHall(d.hall, p, CAMERA.clearance) && all.every((rect) => distanceToRect(p, rect) >= CAMERA.clearance);
    }
    clear.push(ok);
  }
  let bestStart = 0;
  let bestLen = 0;
  for (let start = 0; start < samples; start++) {
    if (clear[start] !== true || clear[(start + samples - 1) % samples] === true) continue;
    let len = 0;
    while (len < samples && clear[(start + len) % samples] === true) len++;
    if (len > bestLen) {
      bestLen = len;
      bestStart = start;
    }
  }
  if (bestLen === 0 && clear.every((c) => c)) bestLen = samples;
  const centre = deg((bestStart + (bestLen - 1) / 2) * DEGREE_STEP);
  const yaw = Math.atan2(Math.sin(d.hall.angle + centre), Math.cos(d.hall.angle + centre));
  return { yaw, spanDeg: bestLen * DEGREE_STEP, radiusMin, radiusMax };
}

function buildPlinths(): readonly Plinth[] {
  const drafts: Draft[] = EXHIBITS.map((e) => {
    const h = HALLS[e.hall] as Hall;
    const slot = Number(e.id.slice(1)) - 1 - e.hall * 8;
    const u = COLUMN_U[Math.floor(slot / 2)] as number;
    const v = slot % 2 === 0 ? -ROW_V : ROW_V;
    const { plinth, assembled, exploded } = sizingFor(e.id, e.showpiece);
    const w = hallToWorld(h, u, v);
    return {
      id: e.id,
      hall: h,
      slot,
      x: w.x,
      z: w.z,
      u,
      v,
      plinth: { ...plinth, height: PLINTH_HEIGHT },
      sizeLimit: { assembled, exploded },
    };
  });
  const asPlinth = (d: Draft, view: Plinth["view"]): Plinth => ({
    id: d.id,
    hall: d.hall.id,
    slot: d.slot,
    x: d.x,
    z: d.z,
    u: d.u,
    v: d.v,
    yaw: d.hall.angle,
    plinth: d.plinth,
    sizeLimit: d.sizeLimit,
    view,
  });
  const rects = drafts.map((d) => footprint(asPlinth(d, { yaw: 0, spanDeg: 0, radiusMin: 0, radiusMax: 0 })));
  return drafts.map((d) => asPlinth(d, clearArc(d, rects, CAMERA.radiusMin, CAMERA.radiusMax)));
}

/** One plinth for each exhibit, in exhibit order. */
export const PLINTHS: readonly Plinth[] = buildPlinths();

export function plinthOf(id: string): Plinth | undefined {
  return PLINTHS.find((p) => p.id === id);
}

/** Where Reset all puts the visitor: in the lobby, facing the rotunda. */
export const VISITOR_START = (() => {
  const p = hallToWorld(LOBBY, LOBBY_U_MAX - 4, 0);
  return { x: p.x, y: CAMERA.eyeHeight, z: p.z, yaw: Math.atan2(p.x, p.z) };
})();

/**
 * The lobby directory board (R10): hung on the lobby's left wall (the side with positive `v`), a little ahead of the
 * visitor's start so that it is in view when the museum opens. Its face looks toward the middle of the lobby.
 */
export const DIRECTORY_BOARD = (() => {
  const u = 30;
  const width = 5.6;
  const height = 2.8;
  /** Height of the board's centre above the floor. */
  const centreY = 2.3;
  const wall = LOBBY.halfWidth;
  const p = hallToWorld(LOBBY, u, wall);
  return {
    u,
    width,
    height,
    centreY,
    /** Where the board meets the wall. */
    x: p.x,
    z: p.z,
    /** Rotation about the vertical axis: the face looks along (sin yaw, cos yaw). */
    yaw: Math.atan2(Math.sin(LOBBY.angle), -Math.cos(LOBBY.angle)),
    /** The visitor sees the board in the panel when closer than this, in metres. */
    panelRange: 7,
  };
})();
