import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

/** The classes of a four-bar linkage by Grashof's rule, named for what the input crank and the output link can do. */
export type GrashofClass = "crankRocker" | "doubleCrank" | "rockerCrank" | "doubleRocker" | "tripleRocker" | "changePoint";

export interface Lengths {
  /** Fixed link between the two ground pivots. */
  d: number;
  /** Input crank, driven by the motor. */
  a: number;
  /** Coupler, joining the crank to the rocker. */
  b: number;
  /** Output rocker. */
  c: number;
}

/** Where the tracing pen sits on the coupler: `p` along it from the crank pin, `q` across it. */
export interface PenOffset {
  p: number;
  q: number;
}

export interface Pose {
  /** Input angle, radians. */
  theta2: number;
  /** Crank pin, coupler-rocker pin and pen, in the drawing plane. Ground pivots are at (-d/2, 0) and (d/2, 0). */
  ax: number;
  ay: number;
  cx: number;
  cy: number;
  px: number;
  py: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** The ground pivots, the crank and rocker pins and the pen path all lie inside these. */
export interface FourBarModel extends ExhibitModel {
  /** What the visitor asked for. A request that cannot close is refused and `lengths` keeps the last valid linkage. */
  readonly requested: Readonly<Lengths>;
  readonly lengths: Readonly<Lengths>;
  readonly pen: Readonly<PenOffset>;
  readonly pose: Readonly<Pose>;
  readonly grashofClass: GrashofClass;
  readonly refused: boolean;
  /** Increases whenever the working lengths or the pen change. */
  readonly revision: number;
  /** Increases whenever the traced curve gains a point or is cleared. */
  readonly traceRevision: number;
  readonly bounds: Readonly<Bounds>;
  /** The traced coupler curve: TRACE_POINTS slots in order of crank phase, filled as the mechanism passes them. */
  readonly trace: Readonly<{ x: Float64Array; y: Float64Array; filled: Uint8Array }>;
  /** Eighths of a crank cycle completed, for ticking sounds. */
  readonly ticks: number;
  readonly refusals: number;
  motorSpeed: number;
  setLength(link: keyof Lengths, value: number): void;
  setPen(axis: keyof PenOffset, value: number): void;
}

export const TRACE_POINTS = 180;
export const DEFAULT_LENGTHS: Readonly<Lengths> = { d: 0.9, a: 0.3, b: 0.8, c: 0.7 };
export const DEFAULT_PEN: Readonly<PenOffset> = { p: 0.5, q: 0.3 };
export const DEFAULT_MOTOR_SPEED = 1.5;

const TAU = 2 * Math.PI;
const EPS = 1e-9;
const SCAN_STEPS = 360;

const wrap = (angle: number): number => angle - TAU * Math.round(angle / TAU);

/** A quadrilateral with these sides exists only if the longest side is shorter than the other three together. */
export function canClose(l: Readonly<Lengths>): boolean {
  const all = [l.d, l.a, l.b, l.c];
  const longest = Math.max(...all);
  const others = all.reduce((sum, v) => sum + v, 0) - longest;
  return all.every((v) => v > 0) && longest < others - 1e-6;
}

/** Grashof's rule: with shortest s, longest l and the others p and q, a link can turn fully only if s + l <= p + q. */
export function classify(l: Readonly<Lengths>): GrashofClass {
  const sides = [l.d, l.a, l.b, l.c];
  const s = Math.min(...sides);
  const longest = Math.max(...sides);
  const rest = sides.reduce((sum, v) => sum + v, 0) - s - longest;
  const gap = s + longest - rest;
  if (Math.abs(gap) < 1e-6) return "changePoint";
  if (gap > 0) return "tripleRocker";
  if (s === l.a) return "crankRocker";
  if (s === l.d) return "doubleCrank";
  if (s === l.c) return "rockerCrank";
  return "doubleRocker";
}

type Mode = "full" | "rock";

interface Drive {
  mode: Mode;
  lo: number;
  hi: number;
}

/** The input angles for which the coupler and rocker can still close the loop. */
function driveFor(l: Readonly<Lengths>): Drive {
  const { d, a, b, c } = l;
  const cMax = (a * a + d * d - (b - c) * (b - c)) / (2 * a * d);
  const cMin = (a * a + d * d - (b + c) * (b + c)) / (2 * a * d);
  if (cMax >= 1 && cMin <= -1) return { mode: "full", lo: 0, hi: TAU };
  if (cMax >= 1) return { mode: "rock", lo: -Math.acos(cMin), hi: Math.acos(cMin) };
  if (cMin <= -1) return { mode: "rock", lo: Math.acos(cMax), hi: TAU - Math.acos(cMax) };
  return { mode: "rock", lo: Math.acos(cMax), hi: Math.acos(cMin) };
}

/** Closes the loop for crank phase `phi` and writes the pose into `out`. Pure kinematics: circle-circle intersection. */
function solve(phi: number, l: Readonly<Lengths>, pen: Readonly<PenOffset>, drive: Drive, out: Pose): void {
  const { d, a, b, c } = l;
  const theta = drive.mode === "full" ? phi : (drive.lo + drive.hi) / 2 + ((drive.hi - drive.lo) / 2) * Math.sin(phi);
  // At the ends of a rocking range the two ways of closing the loop meet, and the mechanism passes to the other one.
  const sigma = drive.mode === "full" || Math.cos(phi) >= 0 ? 1 : -1;
  const ax = -d / 2 + a * Math.cos(theta);
  const ay = a * Math.sin(theta);
  const ex = d / 2 - ax;
  const ey = -ay;
  const dist = Math.hypot(ex, ey);
  const ux = dist < EPS ? 1 : ex / dist;
  const uy = dist < EPS ? 0 : ey / dist;
  const reach = dist < EPS ? 0 : (b * b - c * c + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, b * b - reach * reach));
  const cx = ax + reach * ux - sigma * h * uy;
  const cy = ay + reach * uy + sigma * h * ux;
  const vx = (cx - ax) / b;
  const vy = (cy - ay) / b;
  out.theta2 = theta;
  out.ax = ax;
  out.ay = ay;
  out.cx = cx;
  out.cy = cy;
  out.px = ax + pen.p * vx - pen.q * vy;
  out.py = ay + pen.p * vy + pen.q * vx;
}

export function createModel(_rng: RngStream): FourBarModel {
  const requested: Lengths = { ...DEFAULT_LENGTHS };
  const lengths: Lengths = { ...DEFAULT_LENGTHS };
  const pen: PenOffset = { ...DEFAULT_PEN };
  const pose: Pose = { theta2: 0, ax: 0, ay: 0, cx: 0, cy: 0, px: 0, py: 0 };
  const scratch: Pose = { theta2: 0, ax: 0, ay: 0, cx: 0, cy: 0, px: 0, py: 0 };
  const bounds: Bounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  const trace = { x: new Float64Array(TRACE_POINTS), y: new Float64Array(TRACE_POINTS), filled: new Uint8Array(TRACE_POINTS) };

  let drive: Drive = driveFor(lengths);
  let cls: GrashofClass = classify(lengths);
  let phase = 0;
  let time = 0;
  let refused = false;
  let refusals = 0;
  let revision = 0;
  let traceRevision = 0;
  let filledCount = 0;
  let lastSlot = -1;
  let pathLength = 0;
  let prevPx = 0;
  let prevPy = 0;
  let prevOut = 0;
  let outAngle = 0;
  let inMin = 0;
  let inMax = 0;
  let outMin = 0;
  let outMax = 0;
  let closureError = 0;
  let transmission = 0;

  const outputAngleAt = (p: Pose): number => Math.atan2(p.cy, p.cx - lengths.d / 2);

  /** Computes the pose for the current phase and updates everything derived from it. */
  function evaluate(): void {
    solve(phase, lengths, pen, drive, pose);
    const raw = outputAngleAt(pose);
    outAngle += wrap(raw - prevOut);
    prevOut = raw;
    inMin = Math.min(inMin, pose.theta2);
    inMax = Math.max(inMax, pose.theta2);
    outMin = Math.min(outMin, outAngle);
    outMax = Math.max(outMax, outAngle);
    pathLength += Math.hypot(pose.px - prevPx, pose.py - prevPy);
    prevPx = pose.px;
    prevPy = pose.py;
    const slot = Math.floor((wrap(phase) + Math.PI) / TAU * TRACE_POINTS) % TRACE_POINTS;
    if (trace.filled[slot] === 0) {
      trace.filled[slot] = 1;
      filledCount++;
    }
    trace.x[slot] = pose.px;
    trace.y[slot] = pose.py;
    if (slot !== lastSlot) {
      lastSlot = slot;
      traceRevision++;
    }
    const e1 = Math.abs(Math.hypot(pose.cx - pose.ax, pose.cy - pose.ay) - lengths.b);
    const e2 = Math.abs(Math.hypot(pose.cx - lengths.d / 2, pose.cy) - lengths.c);
    closureError = Math.max(e1, e2);
    const dist = Math.hypot(lengths.d / 2 - pose.ax, pose.ay);
    const cosMu = (lengths.b * lengths.b + lengths.c * lengths.c - dist * dist) / (2 * lengths.b * lengths.c);
    transmission = Math.acos(Math.max(-1, Math.min(1, cosMu)));
  }

  /** Adopts new working lengths or pen: the class, the rocking range and the drawing bounds follow, and the trace starts over. */
  function rebuild(): void {
    drive = driveFor(lengths);
    cls = classify(lengths);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const take = (x: number, y: number): void => {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    };
    take(-lengths.d / 2, 0);
    take(lengths.d / 2, 0);
    for (let i = 0; i < SCAN_STEPS; i++) {
      solve((i / SCAN_STEPS) * TAU, lengths, pen, drive, scratch);
      take(scratch.ax, scratch.ay);
      take(scratch.cx, scratch.cy);
      take(scratch.px, scratch.py);
    }
    bounds.minX = minX;
    bounds.maxX = maxX;
    bounds.minY = minY;
    bounds.maxY = maxY;
    trace.filled.fill(0);
    filledCount = 0;
    lastSlot = -1;
    pathLength = 0;
    solve(phase, lengths, pen, drive, pose);
    prevPx = pose.px;
    prevPy = pose.py;
    prevOut = outputAngleAt(pose);
    outAngle = prevOut;
    inMin = pose.theta2;
    inMax = pose.theta2;
    outMin = outAngle;
    outMax = outAngle;
    revision++;
    evaluate();
  }

  /** Adopts the requested lengths if a linkage with them can close; otherwise refuses and keeps the last valid one. */
  function tryAdopt(): void {
    if (!canClose(requested)) {
      refused = true;
      refusals++;
      return;
    }
    refused = false;
    lengths.d = requested.d;
    lengths.a = requested.a;
    lengths.b = requested.b;
    lengths.c = requested.c;
    rebuild();
  }

  const model: FourBarModel = {
    requested,
    lengths,
    pen,
    pose,
    bounds,
    trace,
    motorSpeed: DEFAULT_MOTOR_SPEED,
    get grashofClass() {
      return cls;
    },
    get refused() {
      return refused;
    },
    get refusals() {
      return refusals;
    },
    get revision() {
      return revision;
    },
    get traceRevision() {
      return traceRevision;
    },
    get ticks() {
      return Math.floor((phase / TAU) * 8);
    },
    setLength(link, value) {
      requested[link] = value;
      tryAdopt();
    },
    setPen(axis, value) {
      pen[axis] = value;
      rebuild();
    },
    step(dt) {
      phase += model.motorSpeed * dt;
      time += dt;
      evaluate();
    },
    reset() {
      Object.assign(requested, DEFAULT_LENGTHS);
      Object.assign(lengths, DEFAULT_LENGTHS);
      Object.assign(pen, DEFAULT_PEN);
      model.motorSpeed = DEFAULT_MOTOR_SPEED;
      phase = 0;
      time = 0;
      refused = false;
      refusals = 0;
      rebuild();
    },
    get metrics(): Metrics {
      const sides = [lengths.d, lengths.a, lengths.b, lengths.c].sort((x, y) => x - y);
      const [s, p, q, l] = sides as [number, number, number, number];
      return {
        groundLength: lengths.d,
        crankLength: lengths.a,
        couplerLength: lengths.b,
        rockerLength: lengths.c,
        penAlong: pen.p,
        penAcross: pen.q,
        motorSpeed: model.motorSpeed,
        grashofClass: cls,
        isGrashof: cls !== "tripleRocker",
        shortestPlusLongest: s + l,
        otherTwoSum: p + q,
        lengthMargin: p + q - (s + l),
        inputAngle: pose.theta2,
        outputAngle: outAngle,
        transmissionAngle: transmission,
        inputSweep: inMax - inMin,
        outputSweep: outMax - outMin,
        crankPinX: pose.ax,
        crankPinY: pose.ay,
        rockerPinX: pose.cx,
        rockerPinY: pose.cy,
        penX: pose.px,
        penY: pose.py,
        closureError,
        traceCoverage: filledCount / TRACE_POINTS,
        traceLength: pathLength,
        cycles: phase / TAU,
        refused,
        refusals,
        time,
      };
    },
    get criterion() {
      const fullInput = drive.mode === "full";
      const sayFull = cls === "crankRocker" || cls === "doubleCrank";
      // The class is read from the lengths alone; the rocking range is read from the geometry of the loop.
      // They agree except at the change point, where both answers are right.
      const classCorrect = cls === "changePoint" || sayFull === fullInput;
      const closes = canClose(lengths) && closureError < 1e-9;
      const refusalHonest = !refused || !canClose(requested);
      return {
        met: classCorrect && closes && refusalHonest,
        detail: `class ${cls}, input ${fullInput ? "turns fully" : "rocks"}, closure error ${closureError.toExponential(1)} m, ${refused ? "refusing" : "accepting"} the request`,
      };
    },
  };
  rebuild();
  return model;
}
