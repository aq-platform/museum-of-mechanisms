/**
 * E24 Hoberman sphere: the mathematics.
 *
 * Thirty hubs sit at the vertices of an icosidodecahedron and are joined along its 60 edges. Every edge
 * carries one scissor unit: two straight bars of length 2ℓ pinned together at their middles over the
 * midpoint of the edge, each end hinged to a short link of length ℓ that is hinged to a hub. All 60 units
 * share one half-angle θ between a bar and its edge, so the hubs can only move along their own rays:
 * the hub radius r follows from the closure of the linkage, cos θ = r / (4 φ ℓ) with φ the golden ratio.
 * A slider-crank turned by a motor sets r, so the sphere expands and folds with every joint staying closed.
 */
import type { Metrics } from "../../core/registry";
import type { ExhibitModel } from "../types";

const GOLDEN = (1 + Math.sqrt(5)) / 2;

/** Bar half-length ℓ: each long bar is 2ℓ, each short link ℓ (metres). */
export const LINK = 0.225;
/** Hub radius when the crank is at top dead centre, the sphere fully open (metres). */
export const HUB_RADIUS_MAX = 1.35;
/** Rod length of the slider-crank, in units of itself. The crank throw is a fraction of it. */
export const ROD = 1;
export const THROW_MIN = 0.6;
export const THROW_MAX = 0.65;
export const PERIOD_MIN = 4;
export const PERIOD_MAX = 24;
export const PERIOD_DEFAULT = 10;
/** The sphere is called expanded to 2.5 times its folded envelope or more. */
export const RATIO_GOAL = 2.5;
/** A joint counts as connected when its bars close to within this distance (metres). */
export const JOINT_TOLERANCE = 1e-9;

/** Edge between two hubs of an icosidodecahedron, 30 vertices and 60 edges. */
export const HUB_COUNT = 30;
export const EDGE_COUNT = 60;
/** Per edge: one pivot and four elbows. Joint ids: hubs, then pivots, then elbows. */
export const PIVOT_BASE = HUB_COUNT;
export const ELBOW_BASE = HUB_COUNT + EDGE_COUNT;
export const JOINT_COUNT = ELBOW_BASE + 4 * EDGE_COUNT;

interface Topology {
  /** Unit direction of each hub, flat xyz. */
  readonly directions: Float64Array;
  /** Hub ids of each edge, two per edge. */
  readonly ends: Int32Array;
  /** Unit vector from the first to the second hub, per edge. */
  readonly axes: Float64Array;
  /** Unit vector from the sphere's centre to the edge's midpoint, per edge. */
  readonly normals: Float64Array;
}

function buildTopology(): Topology {
  const a = 0.5;
  const b = GOLDEN / 2;
  const c = (GOLDEN * GOLDEN) / 2;
  const raw: number[][] = [];
  for (const s of [-1, 1]) raw.push([0, 0, s * GOLDEN], [0, s * GOLDEN, 0], [s * GOLDEN, 0, 0]);
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        raw.push([sx * a, sy * b, sz * c], [sy * b, sz * c, sx * a], [sz * c, sx * a, sy * b]);
      }
  const directions = new Float64Array(HUB_COUNT * 3);
  raw.forEach((v, i) => {
    directions.set([v[0]! / GOLDEN, v[1]! / GOLDEN, v[2]! / GOLDEN], i * 3);
  });
  const edge = 1 / GOLDEN;
  const ends: number[] = [];
  for (let i = 0; i < HUB_COUNT; i++) {
    for (let j = i + 1; j < HUB_COUNT; j++) {
      const d = Math.hypot(directions[i * 3]! - directions[j * 3]!, directions[i * 3 + 1]! - directions[j * 3 + 1]!, directions[i * 3 + 2]! - directions[j * 3 + 2]!);
      if (Math.abs(d - edge) < 1e-9) ends.push(i, j);
    }
  }
  const axes = new Float64Array(EDGE_COUNT * 3);
  const normals = new Float64Array(EDGE_COUNT * 3);
  for (let e = 0; e < EDGE_COUNT; e++) {
    const i = ends[e * 2]! * 3;
    const j = ends[e * 2 + 1]! * 3;
    const dx = directions[j]! - directions[i]!;
    const dy = directions[j + 1]! - directions[i + 1]!;
    const dz = directions[j + 2]! - directions[i + 2]!;
    const dl = Math.hypot(dx, dy, dz);
    axes.set([dx / dl, dy / dl, dz / dl], e * 3);
    const mx = directions[i]! + directions[j]!;
    const my = directions[i + 1]! + directions[j + 1]!;
    const mz = directions[i + 2]! + directions[j + 2]!;
    const ml = Math.hypot(mx, my, mz);
    normals.set([mx / ml, my / ml, mz / ml], e * 3);
  }
  return { directions, ends: Int32Array.from(ends), axes, normals };
}

export const TOPOLOGY: Topology = buildTopology();

/** Distance from the sphere's centre to an edge's midpoint, per unit hub radius. */
const MID_FRACTION = Math.cos(Math.PI / 10);
/** Hub-to-hub distance per unit hub radius. */
const EDGE_FRACTION = 1 / GOLDEN;

/** cos of the bar half-angle for hub radius `r`: the closure of the scissor chain along an edge. */
export function halfAngleOf(r: number): number {
  return Math.acos(Math.min(1, (r * EDGE_FRACTION) / (4 * LINK)));
}

/** The farthest any joint lies from the centre when the hubs are at radius `r`. */
export function envelopeOf(r: number): number {
  const theta = halfAngleOf(r);
  const quarter = (r * EDGE_FRACTION) / 4;
  const outer = Math.hypot(quarter, r * MID_FRACTION + LINK * Math.sin(theta));
  return Math.max(r, outer);
}

/** Hub radius for a crank angle (0 is top dead centre) and crank throw: a slider-crank. */
export function hubRadiusOf(crank: number, crankThrow: number): number {
  const s = Math.sin(crank);
  const x = crankThrow * Math.cos(crank) + Math.sqrt(ROD * ROD - crankThrow * crankThrow * s * s);
  return (HUB_RADIUS_MAX * x) / (ROD + crankThrow);
}

/** A bar of the sphere: indices of its two end joints and the edge it belongs to. */
export interface Bar {
  readonly a: number;
  readonly b: number;
  readonly edge: number;
  /** Side of the edge's plane the bar lies on, +1 or -1. */
  readonly side: number;
}

/** 120 long bars (2ℓ), pinned in pairs at the 60 pivots; 240 short links (ℓ) from hubs to elbows. */
export interface Bars {
  readonly long: readonly Bar[];
  readonly short: readonly Bar[];
}

function buildBars(): Bars {
  const long: Bar[] = [];
  const short: Bar[] = [];
  for (let e = 0; e < EDGE_COUNT; e++) {
    const hubA = TOPOLOGY.ends[e * 2]!;
    const hubB = TOPOLOGY.ends[e * 2 + 1]!;
    const q = ELBOW_BASE + 4 * e;
    // Elbows: q = first cell above the axis, q+1 below, q+2 second cell above, q+3 below.
    long.push({ a: q, b: q + 3, edge: e, side: 1 }, { a: q + 1, b: q + 2, edge: e, side: -1 });
    short.push({ a: hubA, b: q, edge: e, side: 1 }, { a: hubA, b: q + 1, edge: e, side: -1 }, { a: hubB, b: q + 2, edge: e, side: -1 }, { a: hubB, b: q + 3, edge: e, side: 1 });
  }
  return { long, short };
}

export const BARS: Bars = buildBars();

/** Joint positions for one hub radius, flat xyz in metres about the sphere's centre. */
export function jointsAt(r: number, out: Float64Array = new Float64Array(JOINT_COUNT * 3)): Float64Array {
  const { directions, ends, axes, normals } = TOPOLOGY;
  const length = r * EDGE_FRACTION;
  const h = LINK * Math.sin(halfAngleOf(r));
  for (let v = 0; v < HUB_COUNT * 3; v++) out[v] = directions[v]! * r;
  for (let e = 0; e < EDGE_COUNT; e++) {
    const o = e * 3;
    const ax = axes[o]!;
    const ay = axes[o + 1]!;
    const az = axes[o + 2]!;
    const nx = normals[o]! * h;
    const ny = normals[o + 1]! * h;
    const nz = normals[o + 2]! * h;
    const hub = ends[e * 2]! * 3;
    const px = out[hub]!;
    const py = out[hub + 1]!;
    const pz = out[hub + 2]!;
    out.set([px + ax * length * 0.5, py + ay * length * 0.5, pz + az * length * 0.5], (PIVOT_BASE + e) * 3);
    for (let k = 0; k < 4; k++) {
      const along = k < 2 ? 0.25 : 0.75;
      const sign = k % 2 === 0 ? 1 : -1;
      out.set(
        [px + ax * length * along + sign * nx, py + ay * length * along + sign * ny, pz + az * length * along + sign * nz],
        (ELBOW_BASE + 4 * e + k) * 3,
      );
    }
  }
  return out;
}

export interface JointCheck {
  /** Joints whose bars all close to within the tolerance. */
  readonly connected: number;
  /** The largest bar-length error or pivot offset, metres. */
  readonly maxGap: number;
}

const dist = (j: Float64Array, a: number, b: number): number => Math.hypot(j[a * 3]! - j[b * 3]!, j[a * 3 + 1]! - j[b * 3 + 1]!, j[a * 3 + 2]! - j[b * 3 + 2]!);

/**
 * Checks every bar against its length and every pivot against the middle of its two bars,
 * from the joint positions alone.
 */
export function checkJoints(j: Float64Array): JointCheck {
  const open = new Uint8Array(JOINT_COUNT);
  let maxGap = 0;
  const fail = (gap: number, ...ids: number[]): void => {
    maxGap = Math.max(maxGap, gap);
    if (gap > JOINT_TOLERANCE) for (const id of ids) open[id] = 1;
  };
  for (const bar of BARS.short) fail(Math.abs(dist(j, bar.a, bar.b) - LINK), bar.a, bar.b);
  for (const bar of BARS.long) {
    fail(Math.abs(dist(j, bar.a, bar.b) - 2 * LINK), bar.a, bar.b);
    const pivot = PIVOT_BASE + bar.edge;
    const mx = (j[bar.a * 3]! + j[bar.b * 3]!) / 2;
    const my = (j[bar.a * 3 + 1]! + j[bar.b * 3 + 1]!) / 2;
    const mz = (j[bar.a * 3 + 2]! + j[bar.b * 3 + 2]!) / 2;
    fail(Math.hypot(mx - j[pivot * 3]!, my - j[pivot * 3 + 1]!, mz - j[pivot * 3 + 2]!), pivot, bar.a, bar.b);
  }
  let connected = 0;
  for (let id = 0; id < JOINT_COUNT; id++) if (open[id] === 0) connected++;
  return { connected, maxGap };
}

export interface HobermanModel extends ExhibitModel {
  /** Seconds per full turn of the crank. */
  period: number;
  /** Crank throw as a fraction of the connecting rod. */
  crankThrow: number;
  /** Crank angle in radians, 0 at top dead centre (fully open), growing without wrapping. */
  readonly crankAngle: number;
  /** Current hub radius, metres. */
  readonly hubRadius: number;
  /** Joint positions for the current hub radius; recomputed only after the sphere has moved. */
  joints(): Float64Array;
}

export function createModel(): HobermanModel {
  const START_PHASE = 0.5;
  let phase = START_PHASE;
  let hub = 0;
  let envelope = 0;
  let hubMin = 0;
  let hubMax = 0;
  let envelopeMin = 0;
  let envelopeMax = 0;
  const cache = { radius: -1, joints: new Float64Array(JOINT_COUNT * 3), check: { connected: 0, maxGap: 0 } as JointCheck };

  const m: HobermanModel = {
    period: PERIOD_DEFAULT,
    crankThrow: THROW_MIN,
    get crankAngle() {
      return 2 * Math.PI * phase;
    },
    get hubRadius() {
      return hub;
    },
    joints() {
      if (cache.radius !== hub) {
        jointsAt(hub, cache.joints);
        cache.check = checkJoints(cache.joints);
        cache.radius = hub;
      }
      return cache.joints;
    },
    step(dt) {
      phase += dt / m.period;
      hub = hubRadiusOf(2 * Math.PI * phase, m.crankThrow);
      envelope = envelopeOf(hub);
      if (hub < hubMin) hubMin = hub;
      if (hub > hubMax) hubMax = hub;
      if (envelope < envelopeMin) envelopeMin = envelope;
      if (envelope > envelopeMax) envelopeMax = envelope;
    },
    reset() {
      m.period = PERIOD_DEFAULT;
      m.crankThrow = THROW_MIN;
      phase = START_PHASE;
      hub = hubRadiusOf(2 * Math.PI * phase, m.crankThrow);
      envelope = envelopeOf(hub);
      hubMin = hubMax = hub;
      envelopeMin = envelopeMax = envelope;
    },
    get metrics(): Metrics {
      m.joints();
      const lowest = envelopeOf(hubRadiusOf(Math.PI, m.crankThrow));
      const highest = envelopeOf(hubRadiusOf(0, m.crankThrow));
      return {
        crankAngle: m.crankAngle,
        hubRadius: hub,
        envelopeRadius: envelope,
        envelopeMin,
        envelopeMax,
        radiusRatio: envelopeMax / envelopeMin,
        hubRadiusRatio: hubMax / hubMin,
        rangeRatio: highest / lowest,
        halfAngle: halfAngleOf(hub),
        scissorPivots: EDGE_COUNT,
        jointCount: JOINT_COUNT,
        jointsConnected: cache.check.connected,
        maxJointGap: cache.check.maxGap,
      };
    },
    get criterion() {
      m.joints();
      const ratio = envelopeMax / envelopeMin;
      const met = ratio >= RATIO_GOAL && cache.check.connected === JOINT_COUNT;
      return { met, detail: `radius ratio ${ratio.toFixed(3)} (goal ${RATIO_GOAL}), ${cache.check.connected}/${JOINT_COUNT} joints connected, worst gap ${cache.check.maxGap.toExponential(2)} m` };
    },
  };
  m.reset();
  return m;
}
