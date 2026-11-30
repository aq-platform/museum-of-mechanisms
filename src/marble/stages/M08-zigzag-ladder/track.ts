import { stageLayout } from "../../layout";
import type { Vec3Like } from "../../types";

/**
 * M08 Zigzag ladder: the plan of the track, in world metres.
 *
 * Six ramps run side by side along z, each in its own lane 0.19 m west of the one before. The marble enters at the east
 * lane heading north, goes up the first lane, turns through a half circle at the end and comes back down the next, and
 * so on until it comes down the sixth lane heading south to the exit port. Between a ramp and the half circle that
 * follows it the floor steps down, so the marble drops onto the tray: every drop is a bounce that gives up the marble's
 * vertical speed and keeps its horizontal speed, which is how the ladder sheds the energy of an 0.8 m descent without any drag.
 */

const layout = stageLayout("M08");
export const ENTRY = layout.entry;
export const EXIT = layout.exit;

export const RAMP_COUNT = 6;

export const TRACK = {
  /** Distance between lanes; the half circles that join them have half of it as radius. */
  pitch: (ENTRY.position.x - EXIT.position.x) / (RAMP_COUNT - 1),
  /** z where the first ramp starts (the entry rail overlaps it), and where the last one ends (the exit rail overlaps it). */
  firstStart: -0.005,
  lastEnd: -0.12,
  /** z where the ramps that go north end and where the ones that go south end. */
  north: -0.44,
  south: -0.28,
  /** The straight of the tray before a half circle, in which the marble lands. */
  tray: 0.05,
  /** Fall of the floor of each ramp from its start to its end, one per ramp (m). */
  rampDrop: [0.12, 0.06, 0.06, 0.06, 0.04, 0.01],
  /** Fall of the floor of each tray, from its start to the next ramp (m). */
  turnDrop: 0.06,
  /**
   * The entry rail ends just after the first floor begins. Keep this level run short: a handoff from M07 can lose
   * speed at the rail joint, and must reach the descending ramp before it settles on the flat.
   */
  railEnd: -0.015,
  /** The last tray ends here, and the standard rail of the exit starts a little before that. */
  trayEnd: -0.03,
  exitRail: -0.08,
  /** Half width of the channel the marble rolls in: a millimetre or two of play either side of the marble. */
  channel: 0.0145,
  wallHeight: 0.04,
  wallThickness: 0.008,
  floorThickness: 0.006,
  turnSteps: 10,
} as const;

export const X_FIRST = ENTRY.position.x;
export const laneX = (k: number): number => X_FIRST - TRACK.pitch * k;
/** +1 when ramp `k` runs south (towards +z), -1 north. */
export const rampDir = (k: number): 1 | -1 => (k % 2 === 0 ? -1 : 1);

/** Fall from the end of a ramp to the tray below it: what is left of the descent after the ramps and the trays, shared by the six. */
export const FALL =
  (ENTRY.position.y - EXIT.position.y - TRACK.rampDrop.reduce((a, b) => a + b, 0) - (RAMP_COUNT - 1) * TRACK.turnDrop) / RAMP_COUNT;

export interface Ramp {
  readonly index: number;
  readonly x: number;
  readonly dir: 1 | -1;
  /** Marble-centre points at the start and end of the floor. */
  readonly from: Vec3Like;
  readonly to: Vec3Like;
}

export function ramps(): Ramp[] {
  const list: Ramp[] = [];
  let level = ENTRY.position.y;
  for (let k = 0; k < RAMP_COUNT; k++) {
    const dir = rampDir(k);
    const x = laneX(k);
    const startZ = k === 0 ? TRACK.firstStart : dir < 0 ? TRACK.south + TRACK.tray : TRACK.north - TRACK.tray;
    const endZ = k === RAMP_COUNT - 1 ? TRACK.lastEnd : dir < 0 ? TRACK.north : TRACK.south;
    const end = level - (TRACK.rampDrop[k] as number);
    list.push({ index: k, x, dir, from: { x, y: level, z: startZ }, to: { x, y: end, z: endZ } });
    level = end - FALL - (k < RAMP_COUNT - 1 ? TRACK.turnDrop : 0);
  }
  return list;
}

/** The tray after ramp `k` (not the last): a straight, a half circle to the next lane, all flat. */
export function turnPath(list: readonly Ramp[], k: number): Vec3Like[] {
  const r = list[k] as Ramp;
  const next = list[k + 1] as Ramp;
  const y = r.to.y - FALL;
  const r0 = TRACK.pitch / 2;
  const turnZ = r.to.z + r.dir * TRACK.tray;
  const cx = (r.x + next.x) / 2;
  const plan: { x: number; z: number }[] = [{ x: r.x, z: r.to.z }, { x: r.x, z: turnZ }];
  for (let i = 1; i < TRACK.turnSteps; i++) {
    const a = (i / TRACK.turnSteps) * Math.PI;
    plan.push({ x: cx + r0 * Math.cos(a), z: turnZ + r.dir * r0 * Math.sin(a) });
  }
  plan.push({ x: next.x, z: turnZ });
  // The fall of the tray is spread along its length.
  const lengths = plan.map((_, i) => plan.slice(1, i + 1).reduce((sum, p, j) => sum + Math.hypot(p.x - (plan[j] as { x: number }).x, p.z - (plan[j] as { z: number }).z), 0));
  const total = lengths[lengths.length - 1] as number;
  return plan.map((p, i) => ({ x: p.x, y: y - TRACK.turnDrop * ((lengths[i] as number) / total), z: p.z }));
}

/** The rail the marble rides before the first ramp. */
export function entryPath(): Vec3Like[] {
  return [ENTRY.position, { x: X_FIRST, y: ENTRY.position.y, z: TRACK.railEnd }];
}

/** The last tray, from the end of the last ramp to the standard rail. */
export function exitTray(list: readonly Ramp[]): Vec3Like[] {
  const last = list[RAMP_COUNT - 1] as Ramp;
  return [
    { x: last.x, y: EXIT.position.y, z: last.to.z },
    { x: last.x, y: EXIT.position.y, z: TRACK.trayEnd },
  ];
}

/** The standard rail that carries the marble to the exit port. */
export function exitPath(): Vec3Like[] {
  return [
    { x: EXIT.position.x, y: EXIT.position.y, z: TRACK.exitRail },
    EXIT.position,
  ];
}
