import { escapesHole, polygonsOverlap, transformPolygon } from "./polygon";
import type { Vec2 } from "./polygon";

/** Default pressure angle, 20°. */
export const PRESSURE_ANGLE = Math.PI / 9;
/** Default backlash as a fraction of the module, shared between the two gears of a mesh. */
export const DEFAULT_BACKLASH = 0.05;
/** Fewest teeth the generator accepts. Below 17 (at 20°) a standard tooth would be undercut; check with `meshCollisions`. */
export const MIN_TEETH = 8;
/** Thinnest tooth tip accepted, in modules; a pointed tooth is rejected. */
const MIN_TIP_THICKNESS = 0.2;

export interface GearSpec {
  /** Number of teeth. */
  teeth: number;
  /** Module in metres: pitch diameter divided by teeth. Meshing gears share a module. */
  module: number;
  /** Pressure angle in radians. Default 20°. Meshing gears share it. */
  pressureAngle?: number;
  /** Backlash as a fraction of the module, split between the two gears. Default 0.05. */
  backlash?: number;
  /** An internal (ring) gear: its teeth point inward and the outline is the boundary of the toothed hole. */
  internal?: boolean;
}

export interface GearDimensions {
  pitchRadius: number;
  baseRadius: number;
  /** Outer radius of an external gear's teeth; inner radius of an internal gear's teeth. */
  tipRadius: number;
  /** Bottom of the tooth spaces: inner for an external gear, outer for an internal one. */
  rootRadius: number;
  /** Angle between neighbouring teeth, 2π / teeth. */
  toothPitch: number;
}

const inv = (a: number): number => Math.tan(a) - a;

function check(spec: GearSpec): { alpha: number; backlash: number } {
  const alpha = spec.pressureAngle ?? PRESSURE_ANGLE;
  const backlash = spec.backlash ?? DEFAULT_BACKLASH;
  if (!Number.isInteger(spec.teeth) || spec.teeth < MIN_TEETH) throw new RangeError(`teeth must be an integer >= ${MIN_TEETH}`);
  if (!(spec.module > 0)) throw new RangeError("module must be positive");
  if (!(alpha > 0 && alpha <= (35 * Math.PI) / 180)) throw new RangeError("pressure angle must be in (0, 35°]");
  if (!(backlash >= 0 && backlash <= 0.5)) throw new RangeError("backlash must be in [0, 0.5] modules");
  return { alpha, backlash };
}

export function gearDimensions(spec: GearSpec): GearDimensions {
  const { alpha } = check(spec);
  const pitchRadius = (spec.teeth * spec.module) / 2;
  const sign = spec.internal === true ? -1 : 1;
  return {
    pitchRadius,
    baseRadius: pitchRadius * Math.cos(alpha),
    tipRadius: pitchRadius + sign * spec.module,
    rootRadius: pitchRadius - sign * 1.25 * spec.module,
    toothPitch: (2 * Math.PI) / spec.teeth,
  };
}

/**
 * Half the angular width of an external tooth, or of an internal gear's tooth space, at radius r (r >= base radius).
 * The tooth is the involute of the base circle, thinned by half the backlash on the pitch circle.
 */
function halfAngle(spec: GearSpec, r: number): number {
  const { alpha, backlash } = check(spec);
  const rp = (spec.teeth * spec.module) / 2;
  const rb = rp * Math.cos(alpha);
  const thinning = (backlash * spec.module) / (4 * rp);
  const pitchHalf = Math.PI / (2 * spec.teeth) + (spec.internal === true ? thinning : -thinning);
  return pitchHalf + inv(alpha) - inv(Math.acos(Math.min(1, rb / r)));
}

/** Points on the involute flank from radius r0 to r1, at the angle given by `angleAt(r)`. Includes both ends. */
function flank(rb: number, r0: number, r1: number, steps: number, angleAt: (r: number) => number): Vec2[] {
  const t0 = Math.sqrt(Math.max(0, (r0 / rb) ** 2 - 1));
  const t1 = Math.sqrt(Math.max(0, (r1 / rb) ** 2 - 1));
  const out: Vec2[] = [];
  for (let k = 0; k <= steps; k++) {
    const r = rb * Math.sqrt(1 + (t0 + ((t1 - t0) * k) / steps) ** 2);
    const a = angleAt(r);
    out.push({ x: r * Math.cos(a), y: r * Math.sin(a) });
  }
  return out;
}

function arc(r: number, a0: number, a1: number, maxStep: number): Vec2[] {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / maxStep));
  const out: Vec2[] = [];
  for (let k = 0; k <= n; k++) {
    const a = a0 + ((a1 - a0) * k) / n;
    out.push({ x: r * Math.cos(a), y: r * Math.sin(a) });
  }
  return out;
}

export interface OutlineOptions {
  /** Points along each tooth flank. Default 8. */
  flankSteps?: number;
}

/**
 * The gear's outline in its own frame, counter-clockwise, with tooth 0 centred on the +x axis (the angle of tooth i is
 * 2πi/teeth). An external gear's outline bounds the solid; an internal gear's bounds the toothed hole.
 * Throws RangeError if the teeth would be pointed or reach below the base circle (an internal gear needs about 33+ teeth).
 */
export function gearOutline(spec: GearSpec, options: OutlineOptions = {}): Vec2[] {
  const dims = gearDimensions(spec);
  const steps = options.flankSteps ?? 8;
  const n = spec.teeth;
  const pitch = dims.toothPitch;
  const out: Vec2[] = [];

  if (spec.internal === true) {
    const rTip = dims.tipRadius;
    const rRoot = dims.rootRadius;
    if (rTip < dims.baseRadius) throw new RangeError("internal gear tooth tips reach below the base circle: use more teeth");
    const half = (r: number): number => pitch / 2 - halfAngle(spec, r);
    if (2 * rTip * half(rTip) < MIN_TIP_THICKNESS * spec.module) throw new RangeError("internal gear teeth are too pointed");
    for (let i = 0; i < n; i++) {
      const c = i * pitch;
      out.push(...arc(rTip, c - half(rTip), c + half(rTip), 0.05));
      out.push(...flank(dims.baseRadius, rTip, rRoot, steps, (r) => c + half(r)).slice(1));
      const next = c + pitch - half(rRoot);
      out.push(...arc(rRoot, c + half(rRoot), next, 0.05).slice(1, -1));
      out.push(...flank(dims.baseRadius, rTip, rRoot, steps, (r) => c + pitch - half(r)).reverse());
    }
    return dedupe(out);
  }

  const rTip = dims.tipRadius;
  const rRoot = dims.rootRadius;
  const r0 = Math.max(dims.baseRadius, rRoot);
  if (2 * rTip * halfAngle(spec, rTip) < MIN_TIP_THICKNESS * spec.module) throw new RangeError("gear teeth are too pointed: use more teeth or a smaller pressure angle");
  const h0 = halfAngle(spec, r0);
  const hTip = halfAngle(spec, rTip);
  for (let i = 0; i < n; i++) {
    const c = i * pitch;
    if (r0 > rRoot) out.push({ x: rRoot * Math.cos(c - h0), y: rRoot * Math.sin(c - h0) });
    out.push(...flank(dims.baseRadius, r0, rTip, steps, (r) => c - halfAngle(spec, r)));
    out.push(...arc(rTip, c - hTip, c + hTip, 0.05).slice(1, -1));
    out.push(...flank(dims.baseRadius, r0, rTip, steps, (r) => c + halfAngle(spec, r)).reverse());
    if (r0 > rRoot) out.push({ x: rRoot * Math.cos(c + h0), y: rRoot * Math.sin(c + h0) });
    out.push(...arc(rRoot, c + h0, c + pitch - h0, 0.05).slice(1, -1));
  }
  return dedupe(out);
}

/** Drops consecutive duplicate vertices (a flank can meet an arc at a shared point). */
function dedupe(points: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last === undefined || Math.hypot(p.x - last.x, p.y - last.y) > 1e-12) out.push(p);
  }
  return out;
}

function sameTooth(a: GearSpec, b: GearSpec): void {
  const ca = check(a);
  const cb = check(b);
  if (a.module !== b.module) throw new RangeError("meshing gears need the same module");
  if (ca.alpha !== cb.alpha) throw new RangeError("meshing gears need the same pressure angle");
}

/** Distance between the axes of two meshing gears. Internal gear: (ring teeth − pinion teeth) × module / 2. */
export function centerDistance(a: GearSpec, b: GearSpec): number {
  sameTooth(a, b);
  const internals = (a.internal === true ? 1 : 0) + (b.internal === true ? 1 : 0);
  if (internals > 1) throw new RangeError("two internal gears cannot mesh");
  const sum = internals === 1 ? Math.abs(a.teeth - b.teeth) : a.teeth + b.teeth;
  return (sum * a.module) / 2;
}

/**
 * Output angular speed divided by input angular speed. External pairs reverse direction (−Na/Nb); an internal gear and
 * its pinion turn the same way (+Na/Nb).
 */
export function speedRatio(driver: GearSpec, driven: GearSpec): number {
  sameTooth(driver, driven);
  const same = driver.internal === true || driven.internal === true;
  return (same ? 1 : -1) * (driver.teeth / driven.teeth);
}

/**
 * Rotation of an external gear B that meshes with external gear A, given A's rotation. B's centre lies in direction `axis`
 * (radians) from A's. Rotation is that of the outline frame of `gearOutline`: tooth 0 at that angle.
 * It is the exact solution of rolling the pitch circles together, so it holds for every angle and ratio.
 */
export function meshedAngle(teethA: number, teethB: number, angleA: number, axis = 0): number {
  return axis + ((teethB - 1) * Math.PI - teethA * (angleA - axis)) / teethB;
}

/**
 * Rotation of a pinion that meshes inside a ring gear, given the ring's rotation. The pinion's centre lies in direction
 * `axis` from the ring's centre. Both turn the same way.
 */
export function internalMeshedAngle(ringTeeth: number, pinionTeeth: number, ringAngle: number, axis = 0): number {
  return axis + (ringTeeth * (ringAngle - axis) - Math.PI) / pinionTeeth;
}

/** The outlines of gear A (at the origin, turned by `angleA`) and gear B meshed with it on the +x axis at that instant. */
function meshedPair(a: GearSpec, b: GearSpec, angleA: number, outlineA: Vec2[], outlineB: Vec2[]): [Vec2[], Vec2[]] {
  if (b.internal === true) throw new RangeError("put the internal gear first: meshCollisions(ring, pinion)");
  const d = centerDistance(a, b);
  const angleB = a.internal === true ? internalMeshedAngle(a.teeth, b.teeth, angleA) : meshedAngle(a.teeth, b.teeth, angleA);
  return [transformPolygon(outlineA, angleA), transformPolygon(outlineB, angleB, d, 0)];
}

/**
 * Samples `samples` angles of gear A over one full turn (the first gear drives, B meshes with it on the +x axis) and returns
 * the angles at which the two teeth outlines overlap. Empty means the pair meshes without intersecting. When A is an
 * internal gear, B is the pinion inside it.
 */
export function meshCollisions(a: GearSpec, b: GearSpec, samples = 360): number[] {
  const outlineA = gearOutline(a);
  const outlineB = gearOutline(b);
  const bad: number[] = [];
  for (let k = 0; k < samples; k++) {
    const angleA = (2 * Math.PI * k) / samples;
    const [pa, pb] = meshedPair(a, b, angleA, outlineA, outlineB);
    const hit = a.internal === true ? escapesHole(pa, pb) : polygonsOverlap(pa, pb);
    if (hit) bad.push(angleA);
  }
  return bad;
}
