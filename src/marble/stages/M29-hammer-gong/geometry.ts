import { Quaternion, Vector3 } from "three";
import { MARBLE } from "../../constants";
import { STAGE_LAYOUT } from "../../layout";
import { RAIL_SEAT } from "../../rail";
import type { Port, Vec3Like } from "../../types";

/**
 * Where everything of M29 sits. The marble's centre line runs from the entry port down a banked curve and a straight to
 * the treadle, over the treadle, and out along a short fixed rail to the exit port. All numbers are metres and radians.
 */

const plan = STAGE_LAYOUT.find((s) => s.id === "M29");
if (plan === undefined) throw new Error("M29 is missing from the machine plan");

export const ENTRY: Port = plan.entry;
export const EXIT: Port = plan.exit;

/** The floor of the stage's volume, where the supports stand. */
export const FLOOR_Y = (plan.volumes[0] as (typeof plan.volumes)[number]).min.y;

/** Height of the track at the treadle and the exit port. */
export const LEVEL_Y = EXIT.position.y;
/** z of the straight run to the exit port. */
export const RUN_Z = EXIT.position.z;

/** The treadle: a short rail section that pivots about a horizontal axis across the track, at the start of its rails. */
export const TREADLE = {
  /** x of the pivot, where the treadle's rails begin. */
  pivotX: 3.15,
  /** Length of the rails beyond the pivot. */
  length: 0.18,
  /** Tilt when tipped: the far end sits this much above level (radians), so that the treadle's weight on the stop leaves it a little above the fixed exit rail, never below it. */
  level: 0.012,
  /** Resting tilt: the far end of the rails is this much above level until a marble tips it (radians). */
  rest: (3 * Math.PI) / 180,
  /** The fixed rails run on this far under the treadle's start and begin this far under its end, so a marble rolls from one onto the other along rod surfaces, not over rod ends (m). */
  overlap: 0.03,
  /** The hammer arm behind the pivot, beside the track, and how far it sits to the side (m). */
  arm: 0.3,
  side: 0.075,
} as const;

/** Height of the axis of the pivot: the plane of the rod axes at the level track. */
export const PIVOT_Y = LEVEL_Y - RAIL_SEAT;

/**
 * The marble's centre line over the treadle in the treadle's own frame (origin at the pivot, x along the track). Its rods
 * begin behind the pivot, where the resting tilt lowers them below the fixed rails'; they do not collide with the fixed rods.
 */
export const TREADLE_LOCAL: readonly Vec3Like[] = [
  { x: -TREADLE.overlap, y: RAIL_SEAT, z: 0 },
  { x: TREADLE.length, y: RAIL_SEAT, z: 0 },
];

/** The same line for the guard rods, which begin at the pivot, since the tilt would lower them onto the marble behind it. */
export const TREADLE_GUARD_LOCAL: readonly Vec3Like[] = [
  { x: 0, y: RAIL_SEAT, z: 0 },
  { x: TREADLE.length, y: RAIL_SEAT, z: 0 },
];

const approachEnd = TREADLE.pivotX + TREADLE.overlap;
const treadleEnd = TREADLE.pivotX + TREADLE.length;

/** The entry heads south and the run to the treadle heads east: a quarter circle joins them, and its radius is the difference in z. */
const TURN_RADIUS = RUN_Z - ENTRY.position.z;
const ARC_SAMPLES = 24;
/** The descent is spread over this stretch of the plan distance from the entry (m), eased at both ends. */
const DESCENT = { from: 0, to: 1.2 } as const;
/** A banked curve leans into the turn for this speed (m/s). */
const BANK_SPEED = 1;
const MAX_BANK = (25 * Math.PI) / 180;
/** The polyline keeps a point when the curve has turned this far (radians) or run this far (m). */
const TURN = (8 * Math.PI) / 180;
const MAX_SEGMENT = 0.3;

const smoothstep = (u: number): number => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};

interface Sample {
  readonly x: number;
  readonly z: number;
  /** Distance along the plan from the entry. */
  readonly h: number;
}

function planSamples(): Sample[] {
  const { x: x0, z: z0 } = ENTRY.position;
  const out: Sample[] = [];
  for (let i = 0; i <= ARC_SAMPLES; i++) {
    const phi = Math.PI - ((Math.PI / 2) * i) / ARC_SAMPLES;
    out.push({ x: x0 + TURN_RADIUS + TURN_RADIUS * Math.cos(phi), z: z0 + TURN_RADIUS * Math.sin(phi), h: (TURN_RADIUS * Math.PI * i) / (2 * ARC_SAMPLES) });
  }
  // The straight run to the treadle.
  const last = out[out.length - 1] as Sample;
  const steps = Math.ceil((approachEnd - last.x) / 0.02);
  for (let i = 1; i <= steps; i++) {
    const x = last.x + ((approachEnd - last.x) * i) / steps;
    out.push({ x, z: RUN_Z, h: last.h + (x - last.x) });
  }
  return out;
}

export interface Track {
  readonly path: readonly Vec3Like[];
  /** Banking of each point (radians). */
  readonly bank: readonly number[];
}

/** The fixed rail from the entry port to the treadle: curve, descent and straight run. */
export function approachTrack(): Track {
  const samples = planSamples();
  const total = (samples[samples.length - 1] as Sample).h;
  const drop = ENTRY.position.y - LEVEL_Y;
  const dense = samples.map((s) => ({
    x: s.x,
    y: ENTRY.position.y - drop * smoothstep((s.h - DESCENT.from) / (DESCENT.to - DESCENT.from)),
    z: s.z,
    h: s.h,
  }));
  if (total < DESCENT.to) throw new Error("the descent is longer than the approach");

  const kept: number[] = [0];
  let anchor = 0;
  let heading: [number, number, number] | null = null;
  for (let i = 1; i < dense.length; i++) {
    const a = dense[i - 1] as (typeof dense)[number];
    const b = dense[i] as (typeof dense)[number];
    const step: [number, number, number] = [b.x - a.x, b.y - a.y, b.z - a.z];
    const len = Math.hypot(...step);
    if (len < 1e-9) continue;
    const unit: [number, number, number] = [step[0] / len, step[1] / len, step[2] / len];
    heading ??= unit;
    const turned = Math.acos(Math.min(1, heading[0] * unit[0] + heading[1] * unit[1] + heading[2] * unit[2]));
    const p = dense[anchor] as (typeof dense)[number];
    const run = Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z);
    if (i === dense.length - 1 || turned >= TURN || run >= MAX_SEGMENT) {
      kept.push(i);
      anchor = i;
      heading = null;
    }
  }
  const path = kept.map((i) => {
    const d = dense[i] as (typeof dense)[number];
    return { x: d.x, y: d.y, z: d.z };
  });

  // Lean into the turn: bank by the angle at which a marble at BANK_SPEED needs no sideways push.
  const bank = kept.map((_, k) => {
    if (k === 0 || k === path.length - 1) return 0;
    const before = path[Math.max(0, k - 1)] as Vec3Like;
    const at = path[k] as Vec3Like;
    const after = path[Math.min(path.length - 1, k + 1)] as Vec3Like;
    const psi0 = Math.atan2(at.z - before.z, at.x - before.x);
    const psi1 = Math.atan2(after.z - at.z, after.x - at.x);
    const turn = Math.atan2(Math.sin(psi1 - psi0), Math.cos(psi1 - psi0));
    const run = Math.hypot(after.x - before.x, after.z - before.z) / 2;
    if (run < 1e-6) return 0;
    const curvature = Math.abs(turn) / run;
    const lean = Math.min(MAX_BANK, Math.atan((BANK_SPEED ** 2 * curvature) / 9.81));
    return Math.sign(turn) * lean;
  });
  return { path, bank };
}

/** The fixed rail from the treadle's far end to the exit port. */
export function exitTrack(): readonly Vec3Like[] {
  return [
    { x: treadleEnd - TREADLE.overlap, y: LEVEL_Y, z: RUN_Z },
    { x: EXIT.position.x, y: EXIT.position.y, z: EXIT.position.z },
  ];
}

/** The marble's centre line over the treadle when it is level, for the governor. */
export function treadleLine(): readonly Vec3Like[] {
  return [
    { x: TREADLE.pivotX, y: LEVEL_Y, z: RUN_Z },
    { x: treadleEnd, y: LEVEL_Y, z: RUN_Z },
  ];
}

/**
 * Guard rods keep the marble on the steep curved run and over the treadle: one on each side of it and one above, at
 * marble-centre height, so that it cannot be thrown off a crest or out of the bend. They follow a rail at fixed offsets.
 */
export const GUARD = { radius: 0.003, clearance: 0.0015 } as const;

export interface GuardRod {
  readonly centre: Vector3;
  readonly length: number;
  readonly quaternion: Quaternion;
}

const UP = new Vector3(0, 1, 0);

/** Guard rods banked with the rail. Level discharges may omit the roof to clear a receiving rail's rounded nose. */
export function guardRods(path: readonly Vec3Like[], bank: readonly number[] = [], covered = true): GuardRod[] {
  const offset = MARBLE.radius + GUARD.radius + GUARD.clearance;
  const out: GuardRod[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const p = path[i] as Vec3Like;
    const q = path[i + 1] as Vec3Like;
    const a = new Vector3(p.x, p.y, p.z);
    const b = new Vector3(q.x, q.y, q.z);
    const d = b.clone().sub(a);
    const length = d.length();
    d.divideScalar(length);
    // The same frame as the rail's: horizontal sideways, rolled about the direction of travel by the bank.
    const side = new Vector3().crossVectors(UP, d).normalize().applyAxisAngle(d, ((bank[i] ?? 0) + (bank[i + 1] ?? 0)) / 2);
    const normal = new Vector3().crossVectors(d, side).normalize();
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const quaternion = new Quaternion().setFromUnitVectors(UP, d);
    const offsets = [side.clone().multiplyScalar(offset), side.clone().multiplyScalar(-offset)];
    if (covered) offsets.push(normal.clone().multiplyScalar(offset));
    for (const at of offsets) {
      out.push({ centre: mid.clone().add(at), length, quaternion });
    }
  }
  return out;
}
