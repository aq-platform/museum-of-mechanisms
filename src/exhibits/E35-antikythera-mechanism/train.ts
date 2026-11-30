/**
 * The gear train of the mechanism: tooth counts, the order in which gears mesh, and where each gear sits. Pure numbers
 * (no Three.js), shared by the model, which uses the ratios, and the view, which draws the gears.
 */
import { meshedAngle, speedRatio } from "../../lib/parts/involute";

/** Driver and driven tooth counts of one mesh. */
export type Pair = readonly [number, number];

/** Mean Sun: the crank's gear turns the year wheel b1 (223 teeth). */
export const CRANK_PAIR: Pair = [48, 223];
/**
 * Year wheel to the Moon's mean sidereal motion: 254 turns in 19 years. The last pair has equal gears; it only
 * makes the number of meshes even, so the Moon turns the same way as the Sun.
 */
export const MOON_CHAIN: readonly [Pair, Pair, Pair, Pair] = [
  [64, 38],
  [48, 24],
  [127, 32],
  [40, 40],
];
/** Year wheel to the apsides plate that carries the pin-and-slot pivot: one turn in 8.85 years. */
export const APSE_CHAIN: readonly [Pair, Pair] = [
  [20, 59],
  [20, 60],
];
/** Year wheel to the Metonic pointer: 5 turns of its spiral in 19 years. */
export const METONIC_CHAIN: readonly [Pair, Pair] = [
  [20, 38],
  [24, 48],
];
/** Metonic pointer to the Saros pointer: 4 turns of its spiral in 223 months. The 50-tooth gear is an idler. */
export const SAROS_CHAIN: readonly [Pair, Pair] = [
  [188, 50],
  [50, 223],
];

/** Months on one turn of each spiral dial: 5 × 47 = 235 and 4 × 55.75 = 223. */
export const METONIC_TURNS = 5;
export const METONIC_MONTHS = 235;
export const METONIC_YEARS = 19;
export const SAROS_TURNS = 4;
export const SAROS_MONTHS = 223;

/** Signed speed ratio (output over input) of a chain of meshes; each external mesh reverses the direction. */
export function chainRatio(chain: readonly Pair[]): number {
  let ratio = 1;
  for (const [driver, driven] of chain) ratio *= speedRatio({ teeth: driver, module: 1 }, { teeth: driven, module: 1 });
  return ratio;
}

/** One gear on an arbor. Gears on one arbor turn together. */
export interface PlacedGear {
  readonly id: string;
  readonly arbor: string;
  readonly teeth: number;
  /** Module in metres, set by the centre distance of the pair it belongs to. */
  readonly module: number;
  /** Position in the plane of the plate: x across, y up from the plinth top. */
  readonly x: number;
  readonly y: number;
  /** Which layer behind the dial plate it lies in. Meshing gears share a layer. */
  readonly layer: number;
}

export interface Meshing {
  readonly driver: string;
  readonly driven: string;
  /** Direction from the driver's axis to the driven gear's, in radians. */
  readonly axis: number;
  /** Distance between the two axes. */
  readonly distance: number;
}

export interface TrainLayout {
  readonly gears: readonly PlacedGear[];
  readonly meshes: readonly Meshing[];
  readonly arbors: Readonly<Record<string, { x: number; y: number }>>;
}

interface Point {
  x: number;
  y: number;
}

/** Centre of the dials: the Sun, Moon and year wheel arbor. */
export const MAIN_CENTRE: Point = { x: 0, y: 1 };
export const METONIC_CENTRE: Point = { x: -0.25, y: 0.5 };
export const SAROS_CENTRE: Point = { x: 0.25, y: 0.5 };

const polar = (from: Point, r: number, degrees: number): Point => ({
  x: from.x + r * Math.cos((degrees * Math.PI) / 180),
  y: from.y + r * Math.sin((degrees * Math.PI) / 180),
});

/** The lower of the two points at distance ra from a and rb from b. */
function lowerIntersection(a: Point, ra: number, b: Point, rb: number): Point {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d > ra + rb || d < Math.abs(ra - rb)) throw new RangeError("the arbors cannot be placed: the circles do not meet");
  const along = (ra * ra - rb * rb + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, ra * ra - along * along));
  const ux = (b.x - a.x) / d;
  const uy = (b.y - a.y) / d;
  const p1 = { x: a.x + along * ux - h * uy, y: a.y + along * uy + h * ux };
  const p2 = { x: a.x + along * ux + h * uy, y: a.y + along * uy - h * ux };
  return p1.y < p2.y ? p1 : p2;
}

/**
 * Places every gear. Arbors are put where the plate has room, then each pair's module follows from the distance its two
 * arbors are apart, so every pair meshes exactly (centre distance = (Na + Nb) × module / 2).
 */
export function trainLayout(): TrainLayout {
  const crank = { x: MAIN_CENTRE.x - ((CRANK_PAIR[0] + CRANK_PAIR[1]) / 2) * 0.0016, y: MAIN_CENTRE.y };
  const c = polar(MAIN_CENTRE, 0.16, 215);
  const e = polar(MAIN_CENTRE, 0.13, 60);
  const d = lowerIntersection(c, 0.12, e, 0.2);
  const m1 = { x: -0.15, y: 0.78 };
  // One idler serves both meshes, so both must have the same module: distances in the ratio of the tooth sums.
  const idlerModule = 0.002;
  const idler = lowerIntersection(METONIC_CENTRE, ((SAROS_CHAIN[0][0] + SAROS_CHAIN[0][1]) / 2) * idlerModule, SAROS_CENTRE, ((SAROS_CHAIN[1][0] + SAROS_CHAIN[1][1]) / 2) * idlerModule);
  const p = { x: 0.17, y: 0.86 };
  const arbors = {
    crank,
    main: MAIN_CENTRE,
    c,
    d,
    e,
    m1,
    metonic: METONIC_CENTRE,
    idler,
    saros: SAROS_CENTRE,
    p,
  };

  const gears: PlacedGear[] = [];
  const meshes: Meshing[] = [];
  const mesh = (driver: [string, string, number], driven: [string, string, number], layer: number): void => {
    const [idA, arborA, teethA] = driver;
    const [idB, arborB, teethB] = driven;
    const a = arbors[arborA as keyof typeof arbors];
    const b = arbors[arborB as keyof typeof arbors];
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    const module = (2 * distance) / (teethA + teethB);
    for (const [id, arbor, teeth] of [driver, driven]) {
      if (gears.some((g) => g.id === id)) continue;
      const at = arbors[arbor as keyof typeof arbors];
      gears.push({ id, arbor, teeth, module, x: at.x, y: at.y, layer });
    }
    meshes.push({ driver: idA, driven: idB, axis: Math.atan2(b.y - a.y, b.x - a.x), distance });
  };

  mesh(["a1", "crank", CRANK_PAIR[0]], ["b1", "main", CRANK_PAIR[1]], 0);
  mesh(["b2", "main", MOON_CHAIN[0][0]], ["c1", "c", MOON_CHAIN[0][1]], 1);
  mesh(["c2", "c", MOON_CHAIN[1][0]], ["d1", "d", MOON_CHAIN[1][1]], 2);
  mesh(["d2", "d", MOON_CHAIN[2][0]], ["e2", "e", MOON_CHAIN[2][1]], 3);
  mesh(["e1", "e", MOON_CHAIN[3][0]], ["k1", "main", MOON_CHAIN[3][1]], 4);
  mesh(["m0", "main", METONIC_CHAIN[0][0]], ["m1", "m1", METONIC_CHAIN[0][1]], 5);
  mesh(["m2", "m1", METONIC_CHAIN[1][0]], ["m3", "metonic", METONIC_CHAIN[1][1]], 6);
  mesh(["s1", "metonic", SAROS_CHAIN[0][0]], ["si", "idler", SAROS_CHAIN[0][1]], 7);
  mesh(["si", "idler", SAROS_CHAIN[1][0]], ["s2", "saros", SAROS_CHAIN[1][1]], 7);
  mesh(["p1", "main", APSE_CHAIN[0][0]], ["p2", "p", APSE_CHAIN[0][1]], 8);
  mesh(["p3", "p", APSE_CHAIN[1][0]], ["p4", "main", APSE_CHAIN[1][1]], 9);
  return { gears, meshes, arbors };
}

/** Pairs of gears fixed to the same arbor: the second turns with the first. */
const ON_THE_SAME_ARBOR: readonly (readonly [string, string])[] = [
  ["b1", "b2"],
  ["b1", "m0"],
  ["b1", "p1"],
  ["c1", "c2"],
  ["d1", "d2"],
  ["e2", "e1"],
  ["m1", "m2"],
  ["m3", "s1"],
  ["p2", "p3"],
];

/**
 * The rotation of every gear, in the frame of its tooth outline, when the crank gear has turned the crank angle. Meshing
 * gears take `meshedAngle`, so their teeth interleave; gears on one arbor share an angle. The crank turns clockwise.
 */
export function gearAngles(layout: TrainLayout, crankAngle: number): Record<string, number> {
  const angle: Record<string, number> = { a1: -crankAngle };
  const teeth = new Map(layout.gears.map((g) => [g.id, g.teeth]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const [from, to] of ON_THE_SAME_ARBOR) {
      const a = angle[from];
      if (a !== undefined && angle[to] === undefined) {
        angle[to] = a;
        changed = true;
      }
    }
    for (const link of layout.meshes) {
      const a = angle[link.driver];
      const nA = teeth.get(link.driver);
      const nB = teeth.get(link.driven);
      if (a !== undefined && angle[link.driven] === undefined && nA !== undefined && nB !== undefined) {
        angle[link.driven] = meshedAngle(nA, nB, a, link.axis);
        changed = true;
      }
    }
  }
  return angle;
}
