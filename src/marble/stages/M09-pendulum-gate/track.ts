import { stageLayout } from "../../layout";
import type { Vec3Like } from "../../types";

/**
 * The track of M09, the pendulum gate (spec section 5), in metres: x east, z south, y up.
 *
 * A marble comes in on a short upper rail, drops off its lip onto a sloping tray (which takes the speed of most of the
 * fall), is funnelled back onto the standard rail, rounds a left bend, runs the gate straight under the three
 * pendulums, rounds a right bend and leaves at the exit port. Every grade is the drop per metre of run.
 */

const layout = stageLayout("M09");
export const ENTRY = layout.entry;
export const EXIT = layout.exit;

/** Distance between the points of a straight run (m). */
const SAMPLE = 0.01;

export const TRACK = {
  /** The upper rail from the entry to its lip (m) and its grade. */
  upperLength: 0.22,
  upperGrade: 0.01,
  /** The tray starts this far before the lip (m) and ends at this z (m); the lower rail begins this far before the end. */
  trayBeforeLip: 0.05,
  trayEnd: 0.655,
  railOverlap: 0.06,
  /** Straight rail before the first bend and after the second (m), and the radius of both bends (m). */
  lead: 0.08,
  tail: 0.18,
  bendRadius: 0.26,
  /** Roll of the rail at the middle of a bend (rad). */
  bank: 0.2,
  /** Grades of the lower rail: lead and first bend, gate straight, second bend and tail. */
  grades: [0.12, 0.04, 0.035] as readonly [number, number, number],
  /** Distances along the gate straight where the pendulums hang (m), and the steep ramp under each. */
  spots: [0.13, 0.27, 0.41] as readonly number[],
  rampLength: 0.12,
  rampGrade: 0.15,
} as const;

export interface Track {
  /** Marble centres of the upper rail, entry to lip. */
  readonly upper: readonly Vec3Like[];
  /** Marble centres of the lower rail, from the tray to the exit, and its roll at each point. */
  readonly lower: readonly Vec3Like[];
  readonly lowerBank: readonly number[];
  /** Where the tray lies along z (m) and the grade of its floor. */
  readonly tray: { readonly start: number; readonly end: number; readonly grade: number };
  /** The gate straight: its start, unit direction in (x, z) and the lower-rail point indices at either end. */
  readonly gate: { readonly from: Vec3Like; readonly dx: number; readonly dz: number; readonly length: number };
  /** Height of a marble centre on the gate straight at distance `d` from its start. */
  readonly gateY: (d: number) => number;
  /** Height of a marble centre on the tray floor at z. */
  readonly trayY: (z: number) => number;
}

interface Pt {
  x: number;
  z: number;
  bank: number;
  /** Grade of the segment that arrives at this point. */
  grade: number;
}

export function buildTrack(): Track {
  const t = TRACK;
  const x0 = ENTRY.position.x;
  const r = t.bendRadius;
  const upper: Vec3Like[] = [
    { x: x0, y: ENTRY.position.y, z: 0 },
    { x: x0, y: ENTRY.position.y - t.upperGrade * t.upperLength, z: t.upperLength },
  ];

  const start = t.trayEnd - t.railOverlap;
  const pts: Pt[] = [{ x: x0, z: start, bank: 0, grade: t.grades[0] }];
  let x = x0;
  let z = start;
  let heading = Math.PI / 2;

  // Two equal bends, one each way, with a diagonal between them. The turn `a` and the diagonal `d` solve
  // 2 r (1 - cos a) + d sin a = across and 2 r sin a + d cos a = along.
  const across = EXIT.position.x - x0;
  const along = EXIT.position.z - start - t.lead - t.tail;
  const diagonalFor = (a: number): number => (across - 2 * r * (1 - Math.cos(a))) / Math.sin(a);
  const miss = (a: number): number => 2 * r * Math.sin(a) + diagonalFor(a) * Math.cos(a) - along;
  let turn = 0.8;
  for (let i = 0; i < 80; i++) {
    const f = miss(turn);
    turn -= f / ((miss(turn + 1e-6) - f) / 1e-6);
  }
  const diagonal = diagonalFor(turn);

  const bend = (angle: number, grade: number): void => {
    const n = Math.ceil(Math.abs(angle) / 0.08);
    const step = angle / n;
    const chord = 2 * r * Math.sin(Math.abs(step) / 2);
    for (let i = 1; i <= n; i++) {
      heading += step / 2;
      x += chord * Math.cos(heading);
      z += chord * Math.sin(heading);
      heading += step / 2;
      pts.push({ x, z, bank: i === n ? 0 : Math.sign(angle) * t.bank * Math.sin((Math.PI * i) / n), grade });
    }
  };

  z += t.lead;
  pts.push({ x, z, bank: 0, grade: t.grades[0] });
  bend(-turn, t.grades[0]);
  const gateStart = pts.length - 1;
  const dx = Math.cos(heading);
  const dz = Math.sin(heading);
  const bendEnd = { x, z };
  // The gate straight is gentle, with a steep ramp centred on each pendulum so that a marble that was waiting there
  // crosses the pendulum's line quickly once the gap opens. The grade eases in and out of each ramp: an abrupt
  // change of grade makes a kink in the rail where a slow marble can come to rest.
  const half = t.rampLength / 2;
  const gradeAt = (d: number): number => {
    let g = t.grades[1];
    for (const spot of t.spots) {
      const u = Math.abs(d - spot);
      if (u < half) g += (t.rampGrade - t.grades[1]) * 0.5 * (1 + Math.cos((Math.PI * u) / half));
    }
    return g;
  };
  const steps = Math.ceil(diagonal / SAMPLE);
  for (let i = 1; i <= steps; i++) {
    const d = (diagonal * i) / steps;
    const before = (diagonal * (i - 1)) / steps;
    pts.push({ x: bendEnd.x + d * dx, z: bendEnd.z + d * dz, bank: 0, grade: gradeAt((d + before) / 2) });
  }
  x = bendEnd.x + diagonal * dx;
  z = bendEnd.z + diagonal * dz;
  const gateEnd = pts.length - 1;
  bend(turn, t.grades[2]);
  pts.push({ x: EXIT.position.x, z: EXIT.position.z, bank: 0, grade: t.grades[2] });

  // Heights run back from the exit port.
  let y = EXIT.position.y;
  const heights = new Array<number>(pts.length).fill(y);
  for (let i = pts.length - 1; i > 0; i--) {
    const a = pts[i] as Pt;
    const b = pts[i - 1] as Pt;
    y += Math.hypot(a.x - b.x, a.z - b.z) * a.grade;
    heights[i - 1] = y;
  }
  const lower: Vec3Like[] = pts.map((p, i) => ({ x: p.x, y: heights[i] as number, z: p.z }));
  const from = lower[gateStart] as Vec3Like;
  const to = lower[gateEnd] as Vec3Like;
  const gateY = (d: number): number => {
    for (let i = gateStart; i < gateEnd; i++) {
      const a = lower[i] as Vec3Like;
      const b = lower[i + 1] as Vec3Like;
      const da = Math.hypot(a.x - from.x, a.z - from.z);
      const db = Math.hypot(b.x - from.x, b.z - from.z);
      if (d <= db + 1e-9) return a.y + ((b.y - a.y) * (d - da)) / (db - da);
    }
    return to.y;
  };
  const first = lower[0] as Vec3Like;
  return {
    upper,
    lower,
    lowerBank: pts.map((p) => p.bank),
    tray: { start: t.upperLength - t.trayBeforeLip, end: t.trayEnd, grade: t.grades[0] },
    gate: { from, dx, dz, length: Math.hypot(to.x - from.x, to.z - from.z) },
    gateY,
    trayY: (zz) => first.y + t.grades[0] * (first.z - zz),
  };
}
