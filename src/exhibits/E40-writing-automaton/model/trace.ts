/** What the synthesized cams actually draw, and how far that is from the strokes asked for (E40 model checks). */

import type { Point, Stroke } from "./font";
import { type CamSet, penAt } from "./cams";
import { CONTACT_HEIGHT, targetStrokes } from "./paper";

/** Shaft angles sampled per turn when tracing; twice the cam table so nothing between entries is missed. */
export const TRACE_STEPS = 16384;

/** The polylines of ink the pen leaves in one turn of the shaft (the pen is down while z is under CONTACT_HEIGHT). */
export function traceInk(set: CamSet, steps = TRACE_STEPS): Stroke[] {
  const ink: Point[][] = [];
  let current: Point[] | undefined;
  for (let k = 0; k <= steps; k++) {
    const p = penAt(set, (2 * Math.PI * (k % steps)) / steps);
    if (p.z < CONTACT_HEIGHT) {
      if (current === undefined) {
        current = [];
        ink.push(current);
      }
      current.push({ x: p.x, y: p.y });
    } else {
      current = undefined;
    }
  }
  return ink;
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Distance from `p` to the nearest point of any polyline in `strokes`; Infinity when there are none. */
export function distanceToStrokes(p: Point, strokes: readonly Stroke[]): number {
  let best = Infinity;
  for (const stroke of strokes) {
    if (stroke.length === 1) best = Math.min(best, Math.hypot(p.x - (stroke[0] as Point).x, p.y - (stroke[0] as Point).y));
    for (let i = 1; i < stroke.length; i++) {
      best = Math.min(best, distanceToSegment(p, stroke[i - 1] as Point, stroke[i] as Point));
    }
  }
  return best;
}

/** Points spaced at most `spacing` apart along every stroke, vertices included. */
export function sampleStrokes(strokes: readonly Stroke[], spacing: number): Point[] {
  const out: Point[] = [];
  for (const stroke of strokes) {
    out.push(stroke[0] as Point);
    for (let i = 1; i < stroke.length; i++) {
      const a = stroke[i - 1] as Point;
      const b = stroke[i] as Point;
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / spacing));
      for (let j = 1; j <= n; j++) out.push({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n });
    }
  }
  return out;
}

export interface TraceDeviation {
  /** Pieces of ink the cams draw, and strokes that were asked for. They must match one to one. */
  inkStrokes: number;
  targetStrokes: number;
  /** Farthest any ink is from the target strokes (m): ink where it should not be. */
  stray: number;
  /** Farthest any target point is from the ink (m): strokes the pen failed to write. */
  missed: number;
}

/** Compares the pen trace of `set` with the strokes of its word. */
export function traceDeviation(set: CamSet): TraceDeviation {
  const target = targetStrokes(set.word);
  const ink = traceInk(set);
  let stray = 0;
  for (const stroke of ink) for (const p of stroke) stray = Math.max(stray, distanceToStrokes(p, target));
  let missed = 0;
  for (const p of sampleStrokes(target, 0.0005)) missed = Math.max(missed, distanceToStrokes(p, ink));
  return { inkStrokes: ink.length, targetStrokes: target.length, stray, missed };
}
