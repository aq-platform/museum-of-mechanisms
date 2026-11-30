import { Quaternion, Vector3 } from "three";
import type { Vec3Like } from "../../types";
import { GRAVITY } from "../../constants";
import { stageLayout } from "../../layout";

/**
 * The geometry of the wave track (M14): a standard rail that falls from the entry port to the exit port, sideways as
 * well as down, with five humps laid over the fall, banked through the sideways turn and guarded on both sides.
 * Pure functions of the stage's ports in `layout.ts`.
 */

const layout = stageLayout("M14");
export const ENTRY = layout.entry;
export const EXIT = layout.exit;

/** Number of undulations (crests) the marble crosses. */
export const WAVES = 5;
/** Height of each hump above the line it rides on (m). */
export const WAVE_HEIGHT = 0.045;
/** The speed (m/s) the banking of the turn is made for. */
const BANK_SPEED = 0.55;
/** Spacing of the points of the rail (m along the line from entry to exit). The rail is a polyline of this pitch. */
export const POINT_PITCH = 0.0075;
/** The fraction of the run, at each end, over which the fall eases in or out so the rail is level at the ports. */
const EASE = 0.1;
/** The humps cover this part of the run (fraction from the entry); before and after it the fall alone shapes the rail. */
const WAVE_FROM = 0.08;
const WAVE_TO = 0.88;

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Fraction of the total fall that has happened at fraction `u` of the run: slope eases 0 -> steady -> 0. */
function fall(u: number): number {
  // The slope is smooth(u / EASE) up to EASE, 1 until 1 - EASE, then eases back; integrate it numerically once.
  return cumulative(u) / cumulative(1);
}

function cumulative(u: number): number {
  const n = 400;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * u;
    sum += Math.min(smooth(t / EASE), smooth((1 - t) / EASE)) * (u / n);
  }
  return sum;
}

/** Height of the marble's centre at fraction `u` of the run from entry to exit. */
export function heightAt(u: number): number {
  const drop = ENTRY.position.y - EXIT.position.y;
  const t = (u - WAVE_FROM) / (WAVE_TO - WAVE_FROM);
  const hump = t <= 0 || t >= 1 ? 0 : (WAVE_HEIGHT * (1 - Math.cos(2 * Math.PI * WAVES * t))) / 2;
  return ENTRY.position.y - drop * fall(u) + hump;
}

/** The centre line of the marble's centre, from the entry port to the exit port. */
export function wavePath(): Vec3Like[] {
  const a = ENTRY.position;
  const b = EXIT.position;
  const run = Math.hypot(b.x - a.x, b.z - a.z);
  const count = Math.round(run / POINT_PITCH);
  const out: Vec3Like[] = [];
  for (let i = 0; i <= count; i++) {
    const u = i / count;
    // Along the run the line moves sideways with an S-curve, so the rail meets both ports head on.
    const side = u ** 3 * (u * (6 * u - 15) + 10);
    out.push({ x: a.x + (b.x - a.x) * side, y: heightAt(u), z: a.z + (b.z - a.z) * u });
  }
  return out;
}

/**
 * How far the rail is rolled about its direction of travel at each point of `path`, so that the sideways turn is banked for
 * `BANK_SPEED`: a marble at that speed then needs no sideways force from the rods. Level at both ports.
 */
export function wavePathBank(path: readonly Vec3Like[]): number[] {
  const headings = path.map((_, i) => {
    const a = path[Math.max(0, i - 1)] as Vec3Like;
    const b = path[Math.min(path.length - 1, i + 1)] as Vec3Like;
    return Math.atan2(b.z - a.z, b.x - a.x);
  });
  return path.map((_, i) => {
    const j = Math.min(path.length - 1, i + 1);
    const k = Math.max(0, i - 1);
    const length = Math.hypot((path[j] as Vec3Like).x - (path[k] as Vec3Like).x, (path[j] as Vec3Like).z - (path[k] as Vec3Like).z);
    const turn = ((headings[j] as number) - (headings[k] as number)) / length;
    return Math.atan((BANK_SPEED * BANK_SPEED * turn) / GRAVITY);
  });
}

/** A guard wire: a thin rod beside the rail, level with the marble's centre, from `a` to `b`. */
export interface Guard {
  readonly mid: Vector3;
  readonly length: number;
  readonly quaternion: Quaternion;
}

/** Guard wires lie this far from the centre line of the marble (m): the marble's radius, a wire's radius and a little play. */
export const GUARD = { offset: 0.0165, radius: 0.003, margin: 0.045 } as const;

const UP = new Vector3(0, 1, 0);

/**
 * The two guard wires along the rail, one each side, which keep a marble that is carried sideways by a turn on the rods.
 * They run between `GUARD.margin` after the entry port and the same before the exit port, so the marble meets nothing
 * at the ports. `bank` is the rail's banking, as for `addRail`.
 */
export function guardWires(path: readonly Vec3Like[], bank: readonly number[]): Guard[] {
  const out: Guard[] = [];
  let travelled = 0;
  const total = path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - (path[i] as Vec3Like).x, p.y - (path[i] as Vec3Like).y, p.z - (path[i] as Vec3Like).z), 0);
  for (let i = 0; i + 1 < path.length; i++) {
    const p = path[i] as Vec3Like;
    const q = path[i + 1] as Vec3Like;
    const d = new Vector3(q.x - p.x, q.y - p.y, q.z - p.z);
    const length = d.length();
    const from = travelled;
    travelled += length;
    if (from < GUARD.margin || travelled > total - GUARD.margin) continue;
    d.divideScalar(length);
    // The same side vector the rail uses: horizontal, to the left of travel, rolled about the direction of travel by the bank.
    const side = new Vector3().crossVectors(UP, d).normalize();
    side.applyAxisAngle(d, (((bank[i] as number) + (bank[i + 1] as number)) / 2));
    const mid = new Vector3((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
    const quaternion = new Quaternion().setFromUnitVectors(UP, d);
    for (const sign of [1, -1]) out.push({ mid: mid.clone().addScaledVector(side, sign * GUARD.offset), length, quaternion });
  }
  return out;
}
