import { Vector3 } from "three";
import { RAIL_SEAT } from "../../rail";
import type { Vec3Like } from "../../types";

/** One point of the rail: where the marble's centre rides and how far the rail is rolled about its direction of travel. */
export interface TrackPoint extends Vec3Like {
  readonly bank: number;
}

export interface SpiralParams {
  readonly entry: Vec3Like;
  readonly exit: Vec3Like;
  /** Radius of the helix (m). The helix passes through the exit port, so its axis is `radius` west of it. */
  readonly radius: number;
  /** Horizontal run of the S bend that leads from the feed onto the helix (m). */
  readonly bend: number;
  /** Angle between consecutive points on a curve (radians). */
  readonly step: number;
  /** Longest straight piece of the feed (m). */
  readonly feedPiece: number;
  /** Length of the straight run into the exit port (m). The joints between its short pieces settle the marble's speed. */
  readonly exitRun: number;
  /** Slope of the exit run (m/m) and the length of its rail pieces (m). */
  readonly exitSlope: number;
  readonly exitPiece: number;
  /** The last stretch of the exit run is level and one piece of rail (m), so that the marble leaves on rails with no joint. */
  readonly exitCoast: number;
  /** Slope of the feed (m/m), and the x (m) from which the steep descent begins: the feed lies in the thin box over x > 1.8 m. */
  readonly feedSlope: number;
  readonly handover: number;
  /** Speed the marble is expected to carry through the curves (m/s), which sets the banking. */
  readonly speed: number;
}

const G = 9.81;
/** Lengths over which the slope changes (m): from level at the entry, from the feed to the steep descent, from that to the exit run, and from the exit run to level. */
const ENTRY_EASE = 0.3;
const HAND_EASE = 0.4;
const EXIT_EASE = 0.25;
const EXIT_LEVEL = 0.1;

const smooth = (t: number): number => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

interface Plan {
  x: number;
  z: number;
  /** Signed curvature of the plan: positive turns right (towards the south when heading east). */
  k: number;
}

/** The horizontal plan: the feed west from the entry, an S bend, 3 3/4 turns of the helix and the straight run to the exit. */
function plan(p: SpiralParams): Plan[] {
  const R = p.radius;
  const cx = p.exit.x - R;
  // The helix axis lies north of the exit so that the helix leaves its east side heading south, straight into the exit run.
  const cz = p.exit.z - p.exitRun;
  const bendFrom = cx + p.bend;
  const out: Plan[] = [];
  const pieces = Math.ceil((p.entry.x - bendFrom) / p.feedPiece);
  for (let i = 0; i <= pieces; i++) out.push({ x: p.entry.x + ((bendFrom - p.entry.x) * i) / pieces, z: p.entry.z, k: 0 });
  // Two equal arcs from the end of the feed to the south point of the helix, both heading west: first towards the helix.
  const shift = cz + R - p.entry.z;
  const first = shift < 0 ? 1 : -1;
  const alpha = 2 * Math.atan2(Math.abs(shift), p.bend);
  const r = p.bend / (2 * Math.sin(alpha));
  const n = Math.ceil(alpha / p.step);
  let x = bendFrom;
  let z = p.entry.z;
  let heading = Math.PI;
  for (let i = 0; i < 2 * n; i++) {
    const turn = i < n ? first : -first;
    const d = (turn * alpha) / n;
    const chord = 2 * r * Math.sin(Math.abs(d) / 2);
    x += Math.cos(heading + d / 2) * chord;
    z += Math.sin(heading + d / 2) * chord;
    heading += d;
    out.push({ x, z, k: turn / r });
  }
  // Three full turns from the south point of the helix round to it again, then the three quarters round to the east point.
  const start = Math.PI / 2;
  const sweep = 2 * Math.PI * 4 - start;
  const steps = Math.ceil(sweep / p.step);
  for (let i = 1; i <= steps; i++) {
    const a = start + (sweep * i) / steps;
    out.push({ x: cx + R * Math.cos(a), z: cz + R * Math.sin(a), k: 1 / R });
  }
  const braking = p.exitRun - p.exitCoast;
  const run = Math.ceil(braking / p.exitPiece);
  for (let i = 1; i <= run; i++) out.push({ x: p.exit.x, z: cz + (braking * i) / run, k: 0 });
  out.push({ x: p.exit.x, z: p.exit.z, k: 0 });
  return out;
}

/**
 * The marble centre line from the entry port to the exit port with the banking at each point. The drop is spent on a gentle
 * feed, one steep steady slope through the helix (a marble on the standard rail tops out near 1 m/s, so the slope sets only
 * how hard it presses) and the exit run, and the rail is level at both ports. The slopes are eased into one another.
 */
export function spiralTrack(p: SpiralParams): TrackPoint[] {
  const flat = plan(p);
  const cum: number[] = [0];
  for (let i = 1; i < flat.length; i++) {
    const a = flat[i - 1] as Plan;
    const b = flat[i] as Plan;
    cum.push((cum[i - 1] as number) + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const total = cum[cum.length - 1] as number;
  const drop = p.entry.y - p.exit.y;
  const handover = cum[flat.findIndex((q) => q.x <= p.handover)] as number;
  const runStart = total - p.exitRun;
  const slopeAt = (steady: number, m: number): number => {
    if (m < runStart - EXIT_EASE) {
      const wanted = p.feedSlope + (steady - p.feedSlope) * smooth((m - handover) / HAND_EASE);
      return wanted * smooth(m / ENTRY_EASE);
    }
    if (m < runStart) return steady + (p.exitSlope - steady) * smooth((m - runStart + EXIT_EASE) / EXIT_EASE);
    return p.exitSlope * (1 - smooth((m - (total - p.exitCoast - EXIT_LEVEL)) / EXIT_LEVEL));
  };
  // The fall along the path on a fine grid: one integration, so heights never run backwards between points.
  const GRID = 4000;
  const fallTable = (steady: number): number[] => {
    const table = [0];
    for (let i = 0; i < GRID; i++) {
      table.push((table[i] as number) + slopeAt(steady, ((i + 0.5) * total) / GRID) * (total / GRID));
    }
    return table;
  };
  // The steady slope that spends the whole drop: bisection, as the fall grows steadily with it.
  let lo = 0;
  let hi = 2;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if ((fallTable(mid)[GRID] as number) < drop) lo = mid;
    else hi = mid;
  }
  const table = fallTable((lo + hi) / 2);
  const scale = drop / (table[GRID] as number);
  const heightAt = (s: number): number => {
    const x = (s / total) * GRID;
    const k = Math.min(GRID - 1, Math.floor(x));
    const fall = (table[k] as number) + ((table[k + 1] as number) - (table[k] as number)) * (x - k);
    return p.entry.y - fall * scale;
  };
  const kappa = (i: number): number => {
    const w = 0.12;
    let sum = 0;
    let count = 0;
    for (let j = 0; j < flat.length; j++) {
      if (Math.abs((cum[j] as number) - (cum[i] as number)) <= w) {
        sum += (flat[j] as Plan).k;
        count++;
      }
    }
    return sum / count;
  };
  return flat.map((pt, i) => {
    const s = cum[i] as number;
    const ends = smooth(s / 0.25) * smooth((total - s) / 0.25);
    return { x: pt.x, y: heightAt(s), z: pt.z, bank: Math.atan((p.speed * p.speed * kappa(i)) / G) * ends };
  });
}

/** Total length of a track (m). */
function trackLength(track: readonly Vec3Like[]): number {
  let sum = 0;
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1] as Vec3Like;
    const b = track[i] as Vec3Like;
    sum += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return sum;
}

const UP = new Vector3(0, 1, 0);

/**
 * The centre line that, given to the standard rail helper, puts a second pair of rods above the marble (a cage), with
 * `clearance` metres of play. Left out for `margin` metres at each end so the ports stay open.
 */
export function cageTrack(track: readonly TrackPoint[], margin: number, clearance: number, endMargin = margin): TrackPoint[] {
  const length = trackLength(track);
  let run = 0;
  const out: TrackPoint[] = [];
  track.forEach((pt, i) => {
    if (i > 0) {
      const a = track[i - 1] as TrackPoint;
      run += Math.hypot(pt.x - a.x, pt.y - a.y, pt.z - a.z);
    }
    if (run < margin || run > length - endMargin) return;
    const a = track[Math.max(0, i - 1)] as TrackPoint;
    const b = track[Math.min(track.length - 1, i + 1)] as TrackPoint;
    const d = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
    const side = new Vector3().crossVectors(UP, d).normalize().applyAxisAngle(d, pt.bank);
    const up = new Vector3().crossVectors(d, side).normalize().multiplyScalar(2 * RAIL_SEAT + clearance);
    out.push({ x: pt.x + up.x, y: pt.y + up.y, z: pt.z + up.z, bank: pt.bank });
  });
  return out;
}
