import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel, PadPreset, Point2 } from "../types";

export const MIN_SCALE = 2;
export const MAX_SCALE = 5;
export const DEFAULT_SCALE = 3;
/** Length of each bar of the tracing parallelogram, in metres. */
export const LINK = 0.16;
/** The fixed pivot, in table coordinates (x across the hall, z along it). */
export const PIVOT: Point2 = { x: -0.75, y: 0 };
/** The drawing sheet under the stylus: its centre relative to the pivot and its side. */
export const SHEET_CENTRE = 0.17;
export const SHEET_SIDE = 0.12;
const TRACE_SPEED = 0.15;
const HOLD_SECONDS = 1.5;
const MAX_PATH_LENGTH = 3;
const MAX_POINTS = 4000;
const TICK_SPACING = 0.01;
const RATIO_TOLERANCE = 0.005;

const ring = (n: number): Point2[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: 0.5 + 0.4 * Math.cos((2 * Math.PI * i) / n), y: 0.5 + 0.4 * Math.sin((2 * Math.PI * i) / n) }));

export const PRESETS: readonly PadPreset[] = [
  {
    id: "house",
    path: [
      { x: 0.15, y: 0.85 }, { x: 0.15, y: 0.45 }, { x: 0.5, y: 0.12 }, { x: 0.85, y: 0.45 }, { x: 0.85, y: 0.85 }, { x: 0.15, y: 0.85 },
    ],
  },
  { id: "wave", path: Array.from({ length: 25 }, (_, i) => ({ x: 0.08 + (0.84 * i) / 24, y: 0.5 + 0.3 * Math.sin((2 * Math.PI * i) / 12) })) },
  { id: "circle", path: ring(32) },
];

/** The two arm angles that place the tracing point at `t` (two-link inverse kinematics, equal links). */
function solveArms(tx: number, tz: number): { u: number; v: number } {
  const d = Math.hypot(tx, tz);
  const phi = Math.atan2(tz, tx);
  const gamma = Math.acos(Math.min(1, d / (2 * LINK)));
  return { u: phi + gamma, v: phi - gamma };
}

export interface PantographModel extends ExhibitModel {
  readonly scale: number;
  setScale(value: number): void;
  /** Replaces the drawing with a path in the unit square (y down) and starts the copy again. */
  setPath(path: readonly Point2[]): void;
  /** Joints in table coordinates, from the arm angles. */
  readonly joints: Joints;
  /** Recorded points as flat x, z pairs: `count` points are valid. */
  readonly trace: { readonly tracer: Float64Array; readonly pencil: Float64Array; readonly count: number };
  /** Increases once per `TICK_SPACING` of tracer travel. */
  readonly ticks: number;
  readonly copies: number;
}

export interface Joints {
  /** Arm direction angles of the first and second bar families. */
  u: number;
  v: number;
  /** Hinge on the long arm, the tracing point and the hinge on the return arm of the small parallelogram. */
  m: Point2;
  tracer: Point2;
  n: Point2;
  /** Free corners of the large parallelogram and the pencil. */
  j: Point2;
  q: Point2;
  pencil: Point2;
}

export function createModel(_rng: RngStream): PantographModel {
  let scale = DEFAULT_SCALE;
  let path: Point2[] = PRESETS[0]?.path.slice() ?? [];
  let cumulative: number[] = [];
  let pathLength = 0;
  let travelled = 0;
  let hold = 0;
  let copies = 0;
  let count = 0;
  let tracerLength = 0;
  let pencilLength = 0;
  const tracerTrace = new Float64Array(MAX_POINTS * 2);
  const pencilTrace = new Float64Array(MAX_POINTS * 2);
  const joints: Joints = {
    u: 0,
    v: 0,
    m: { x: 0, y: 0 },
    tracer: { x: 0, y: 0 },
    n: { x: 0, y: 0 },
    j: { x: 0, y: 0 },
    q: { x: 0, y: 0 },
    pencil: { x: 0, y: 0 },
  };

  const toSheet = (p: Point2): Point2 => ({
    x: PIVOT.x + SHEET_CENTRE + (p.x - 0.5) * SHEET_SIDE,
    y: PIVOT.y + (p.y - 0.5) * SHEET_SIDE,
  });

  const index = (): void => {
    cumulative = [0];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1] as Point2;
      const b = path[i] as Point2;
      cumulative.push((cumulative[i - 1] as number) + Math.hypot(b.x - a.x, b.y - a.y) * SHEET_SIDE);
    }
    pathLength = cumulative[cumulative.length - 1] ?? 0;
  };

  /** Moves the linkage so the stylus is at arc length `s` of the path. The pencil comes from the bars, not from the scale. */
  const pose = (s: number): void => {
    let i = 1;
    while (i < cumulative.length - 1 && (cumulative[i] as number) < s) i++;
    const a = path[i - 1] as Point2;
    const b = path[i] as Point2;
    const c0 = cumulative[i - 1] as number;
    const span = (cumulative[i] as number) - c0;
    const f = span > 0 ? Math.min(1, Math.max(0, (s - c0) / span)) : 0;
    const t = toSheet({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
    const rx = t.x - PIVOT.x;
    const rz = t.y - PIVOT.y;
    const { u, v } = solveArms(rx, rz);
    const ux = Math.cos(u);
    const uz = Math.sin(u);
    const vx = Math.cos(v);
    const vz = Math.sin(v);
    joints.u = u;
    joints.v = v;
    joints.m = { x: PIVOT.x + LINK * ux, y: PIVOT.y + LINK * uz };
    joints.n = { x: PIVOT.x + LINK * vx, y: PIVOT.y + LINK * vz };
    joints.tracer = { x: PIVOT.x + LINK * (ux + vx), y: PIVOT.y + LINK * (uz + vz) };
    joints.j = { x: PIVOT.x + scale * LINK * ux, y: PIVOT.y + scale * LINK * uz };
    joints.q = { x: PIVOT.x + scale * LINK * vx, y: PIVOT.y + scale * LINK * vz };
    joints.pencil = { x: PIVOT.x + scale * LINK * (ux + vx), y: PIVOT.y + scale * LINK * (uz + vz) };
  };

  const record = (): void => {
    if (count >= MAX_POINTS) return;
    if (count > 0) {
      tracerLength += Math.hypot(joints.tracer.x - (tracerTrace[2 * count - 2] as number), joints.tracer.y - (tracerTrace[2 * count - 1] as number));
      pencilLength += Math.hypot(joints.pencil.x - (pencilTrace[2 * count - 2] as number), joints.pencil.y - (pencilTrace[2 * count - 1] as number));
    }
    tracerTrace[2 * count] = joints.tracer.x;
    tracerTrace[2 * count + 1] = joints.tracer.y;
    pencilTrace[2 * count] = joints.pencil.x;
    pencilTrace[2 * count + 1] = joints.pencil.y;
    count++;
  };

  const restart = (): void => {
    travelled = 0;
    hold = 0;
    count = 0;
    tracerLength = 0;
    pencilLength = 0;
    pose(0);
    record();
  };

  const linkageRatio = (): number => {
    const dt = Math.hypot(joints.tracer.x - PIVOT.x, joints.tracer.y - PIVOT.y);
    const dp = Math.hypot(joints.pencil.x - PIVOT.x, joints.pencil.y - PIVOT.y);
    return dt > 0 ? dp / dt : scale;
  };
  const copyRatio = (): number => (tracerLength > 1e-6 ? pencilLength / tracerLength : linkageRatio());

  index();
  restart();

  return {
    get scale() {
      return scale;
    },
    get joints() {
      return joints;
    },
    get trace() {
      return { tracer: tracerTrace, pencil: pencilTrace, count };
    },
    get ticks() {
      return Math.floor(tracerLength / TICK_SPACING);
    },
    get copies() {
      return copies;
    },
    setScale(value) {
      const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number.isFinite(value) ? value : DEFAULT_SCALE));
      if (next === scale) return;
      scale = next;
      restart();
    },
    setPath(drawn) {
      const clean: Point2[] = [];
      let length = 0;
      for (const p of drawn) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        const q = { x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) };
        const last = clean[clean.length - 1];
        if (last !== undefined) {
          const step = Math.hypot(q.x - last.x, q.y - last.y) * SHEET_SIDE;
          if (step === 0) continue;
          if (length + step > MAX_PATH_LENGTH) break;
          length += step;
        }
        clean.push(q);
      }
      if (clean.length < 2) return;
      path = clean;
      index();
      restart();
    },
    step(dt) {
      if (travelled >= pathLength) {
        hold += dt;
        if (hold >= HOLD_SECONDS) restart();
        return;
      }
      travelled = Math.min(pathLength, travelled + TRACE_SPEED * dt);
      pose(travelled);
      record();
      if (travelled >= pathLength) copies++;
    },
    reset() {
      scale = DEFAULT_SCALE;
      path = PRESETS[0]?.path.slice() ?? [];
      copies = 0;
      index();
      restart();
    },
    get metrics(): Metrics {
      return {
        scale,
        copyRatio: copyRatio(),
        linkageRatio: linkageRatio(),
        tracerLength,
        pencilLength,
        tracerX: joints.tracer.x,
        tracerZ: joints.tracer.y,
        pencilX: joints.pencil.x,
        pencilZ: joints.pencil.y,
        pathLength,
        copies,
      };
    },
    get criterion() {
      const ratio = copyRatio();
      const met = scale >= MIN_SCALE && scale <= MAX_SCALE && Math.abs(ratio / scale - 1) <= RATIO_TOLERANCE && Math.abs(linkageRatio() / scale - 1) <= RATIO_TOLERANCE;
      return { met, detail: `copy ${ratio.toFixed(4)}× for scale ${scale.toFixed(2)}×` };
    },
  };
}
