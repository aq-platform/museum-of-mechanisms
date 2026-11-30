/**
 * Rails in plan view as arcs of one radius joined by a straight, the shortest such path between two poses (a Dubins path).
 * A marble loses speed in proportion to the angle a rail turns through and is thrown off a bend that is too sharp, so the rails
 * of the lift turn through as little as the ends allow and never faster than the radius.
 *
 * Plan coordinates are (x, z) with x east and z south, and a heading is atan2(dz, dx), so a heading that grows is a right turn.
 */

export interface PlanPose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export interface PlanPoint {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  /** Distance along the path from its start (m). */
  readonly s: number;
  /** Signed curvature, positive for a right turn (1/m). */
  readonly curvature: number;
}

type Word = "LSL" | "LSR" | "RSL" | "RSR";

const TAU = 2 * Math.PI;
const mod = (a: number): number => ((a % TAU) + TAU) % TAU;

interface Solution {
  readonly word: Word;
  /** Arc, straight and arc, in units of the radius (angles for the arcs). */
  readonly t: number;
  readonly p: number;
  readonly q: number;
}

/** The four arc-line-arc paths between two poses, in the frame where the first pose is at the origin and the second on the x axis. */
function solve(alpha: number, beta: number, d: number): Solution[] {
  const sa = Math.sin(alpha);
  const sb = Math.sin(beta);
  const ca = Math.cos(alpha);
  const cb = Math.cos(beta);
  const cab = Math.cos(alpha - beta);
  const out: Solution[] = [];

  let psq = 2 + d * d - 2 * cab + 2 * d * (sa - sb);
  if (psq >= 0) {
    const tmp = Math.atan2(cb - ca, d + sa - sb);
    out.push({ word: "LSL", t: mod(-alpha + tmp), p: Math.sqrt(psq), q: mod(beta - tmp) });
  }
  psq = 2 + d * d - 2 * cab + 2 * d * (sb - sa);
  if (psq >= 0) {
    const tmp = Math.atan2(ca - cb, d - sa + sb);
    out.push({ word: "RSR", t: mod(alpha - tmp), p: Math.sqrt(psq), q: mod(-beta + tmp) });
  }
  psq = -2 + d * d + 2 * cab + 2 * d * (sa + sb);
  if (psq >= 0) {
    const p = Math.sqrt(psq);
    const tmp = Math.atan2(-ca - cb, d + sa + sb) - Math.atan2(-2, p);
    out.push({ word: "LSR", t: mod(-alpha + tmp), p, q: mod(-mod(beta) + tmp) });
  }
  psq = -2 + d * d + 2 * cab - 2 * d * (sa + sb);
  if (psq >= 0) {
    const p = Math.sqrt(psq);
    const tmp = Math.atan2(ca + cb, d - sa - sb) - Math.atan2(2, p);
    out.push({ word: "RSL", t: mod(alpha - tmp), p, q: mod(beta - tmp) });
  }
  return out;
}

/** Walks a solution from the start pose and returns its points about `step` apart. */
function walk(from: PlanPose, solution: Solution, radius: number, step: number): PlanPoint[] {
  const turns: Record<string, number> = { L: 1, S: 0, R: -1 };
  const legs = [
    { length: solution.t * radius, turn: turns[solution.word[0] as string] as number },
    { length: solution.p * radius, turn: 0 },
    { length: solution.q * radius, turn: turns[solution.word[2] as string] as number },
  ];
  const total = legs.reduce((sum, l) => sum + l.length, 0);
  const count = Math.max(2, Math.ceil(total / step));
  const out: PlanPoint[] = [];
  let x = from.x;
  let y = -from.z;
  let angle = -from.heading;
  let walked = 0;
  let leg = 0;
  let legStart = 0;
  for (let i = 0; i <= count; i++) {
    const target = (total * i) / count;
    // Advance along the path to `target`, one leg at a time.
    while (walked < target - 1e-12) {
      const current = legs[leg] as { length: number; turn: number };
      const move = Math.min(target - walked, legStart + current.length - walked);
      if (current.turn === 0) {
        x += Math.cos(angle) * move;
        y += Math.sin(angle) * move;
      } else {
        const turn = (current.turn * move) / radius;
        const k = current.turn / radius;
        x += (Math.sin(angle + turn) - Math.sin(angle)) / k;
        y += (-Math.cos(angle + turn) + Math.cos(angle)) / k;
        angle += turn;
      }
      walked += move;
      if (walked >= legStart + current.length - 1e-12 && leg < legs.length - 1) {
        legStart += current.length;
        leg++;
      }
    }
    out.push({ x, z: -y, heading: -angle, s: target, curvature: -(legs[leg] as { turn: number }).turn / radius });
  }
  return out;
}

/**
 * Samples the shortest arc-line-arc path of the given turning radius from `from` to `to`, about every `step` metres.
 * Throws when there is no such path.
 */
export function arcLineArc(from: PlanPose, to: PlanPose, radius: number, step: number): PlanPoint[] {
  // Work in the usual orientation (y up): a left turn is then a growing angle.
  const dx = to.x - from.x;
  const dy = -(to.z - from.z);
  const theta = Math.atan2(dy, dx);
  const alpha = mod(-from.heading - theta);
  const beta = mod(-to.heading - theta);
  const candidates = solve(alpha, beta, Math.hypot(dx, dy) / radius)
    .sort((u, v) => u.t + u.p + u.q - (v.t + v.p + v.q))
    .map((solution) => walk(from, solution, radius, step));
  // Take the shortest that really ends on the target pose.
  const found = candidates.find((path) => {
    const last = path[path.length - 1] as PlanPoint;
    const turn = Math.atan2(Math.sin(last.heading - to.heading), Math.cos(last.heading - to.heading));
    return Math.hypot(last.x - to.x, last.z - to.z) < 1e-6 && Math.abs(turn) < 1e-6;
  });
  if (found === undefined) throw new Error("No arc-line-arc path between the poses");
  return found;
}
