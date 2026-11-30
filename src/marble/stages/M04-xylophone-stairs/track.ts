import { MARBLE } from "../../constants";
import { stageLayout } from "../../layout";
import type { Vec3Like } from "../../types";

/**
 * M04 Xylophone stairs: the plan of the track, in world metres.
 *
 * A marble enters heading north (-z) on the standard rail, rolls off its end and drops down four steps, one brass bar to
 * a step, onto a flat tray. A gutter (a quarter circle, a straight across and a quarter circle) turns it round, it drops
 * down four more bars heading south, and it lands on a last tray that hands it to the standard rail of the exit port.
 * Every drop is a bounce that gives up the marble's vertical speed and keeps its horizontal speed, which is how the
 * stairs shed the energy of a 0.6 m fall without any drag; the tilt of the bars sets how much forward speed each bounce
 * adds or takes away.
 */

const layout = stageLayout("M04");
export const ENTRY = layout.entry;
export const EXIT = layout.exit;

/** x of the going leg and of the returning leg. */
export const X_GO = ENTRY.position.x;
export const X_BACK = EXIT.position.x;

export const BAR_COUNT = 8;
/** Bars on each of the two flights. */
export const FLIGHT = BAR_COUNT / 2;
/** A just-intonation major scale, one ratio per bar: the lowest bar is struck first. */
export const SCALE: readonly number[] = [1, 9 / 8, 5 / 4, 4 / 3, 3 / 2, 5 / 3, 15 / 8, 2];

export const TRACK = {
  /** z where the entry rail ends (marble centre), and the middle of the first bar of the going flight. */
  railEnd: -0.09,
  firstBar: -0.15,
  /** Distance from one bar to the next, bar width along z and thickness. A bar's length is set by its note. */
  pitch: 0.12,
  barWidth: 0.11,
  /** The last bar of each flight is wider, so a marble hopping off the one before cannot clear it. */
  lastBarExtra: 0.04,
  barThickness: 0.012,
  /**
   * Tilt of the bars towards the marble's way on (radians). A bounce on a bar tilted forward nudges the marble on, so
   * the going flight speeds it up; the returning flight is tilted back a little and each bounce takes a little off.
   */
  tiltGo: 0.05,
  tiltBack: -0.01,
  /** The short fall onto a tray, which keeps the marble from hopping off it. */
  trayDrop: 0.03,
  /** Half width of the channel the marble drops in: a millimetre or two of play either side of the marble. */
  channel: 0.0145,
  /** z where the turn starts, and the fall of the marble centre through it. */
  turnStart: -0.8,
  turnDrop: 0.065,
  /** Radius of the two quarter-circle corners of the turn, and the points that draw each of them. */
  corner: 0.12,
  cornerSteps: 8,
  /** Where the returning flight's first tray ends, and the middle of its first bar. */
  trayBEnd: -0.74,
  returnFirstBar: -0.655,
  /** Where the last tray ends, and the standard rail of the exit begins (a little earlier, so the marble meets the rods while the tray still carries it). */
  trayCEnd: -0.1,
  exitRail: -0.18,
  /** Wall height above the floor and wall and floor thickness. */
  wallHeight: 0.04,
  wallThickness: 0.008,
  floorThickness: 0.006,
} as const;

/** Fall from one marble-centre level to the next down the bars: what is left of the 0.6 m after the trays and the turn. */
export const DROP = (ENTRY.position.y - EXIT.position.y - 2 * TRACK.trayDrop - TRACK.turnDrop) / BAR_COUNT;

/** Heights of the marble centre on the trays: A at the end of the going flight, B where the turn comes out. */
export const TRAY_A_Y = ENTRY.position.y - DROP * FLIGHT - TRACK.trayDrop;
export const TRAY_B_Y = TRAY_A_Y - TRACK.turnDrop;

export interface Bar {
  readonly index: number;
  /** Centre of the top face. */
  readonly top: Vec3Like;
  readonly length: number;
  /** Size along the marble's way. */
  readonly width: number;
  readonly note: number;
  /** +1 when the marble travels towards +z over this bar, -1 towards -z. */
  readonly dir: 1 | -1;
  /** Tilt towards the marble's way on (negative: the bar rises towards it). */
  readonly tilt: number;
}

/** z of the edge of a bar that the marble arrives at, and of the one it leaves by. */
export const arrivalEdge = (b: Bar): number => b.top.z - (b.dir * b.width) / 2;
export const departureEdge = (b: Bar): number => b.top.z + (b.dir * b.width) / 2;

/** Height of the marble centre on bar `i`. */
export function barLevel(i: number): number {
  return i < FLIGHT ? ENTRY.position.y - DROP * (i + 1) : TRAY_B_Y - DROP * (i - FLIGHT + 1);
}

/** Bars shorten as the pitch rises: a bar's frequency goes with the inverse square of its length. */
export function bars(): Bar[] {
  return Array.from({ length: BAR_COUNT }, (_, i) => {
    const note = SCALE[i] as number;
    const going = i < FLIGHT;
    const width = i === FLIGHT - 1 || i === BAR_COUNT - 1 ? TRACK.barWidth + TRACK.lastBarExtra : TRACK.barWidth;
    return {
      index: i,
      top: {
        x: going ? X_GO : X_BACK,
        y: barLevel(i) - MARBLE.radius,
        // The wider last bar keeps the edge the marble arrives at where the pitch puts it.
        z: going
          ? TRACK.firstBar - i * TRACK.pitch - (width - TRACK.barWidth) / 2
          : TRACK.returnFirstBar + (i - FLIGHT) * TRACK.pitch + (width - TRACK.barWidth) / 2,
      },
      length: 0.2 / Math.sqrt(note),
      width,
      note,
      dir: going ? -1 : 1,
      tilt: going ? TRACK.tiltGo : TRACK.tiltBack,
    };
  });
}

/** The rail the marble rides before the first drop. */
export function entryPath(): Vec3Like[] {
  return [
    { x: X_GO, y: ENTRY.position.y, z: ENTRY.position.z },
    { x: X_GO, y: ENTRY.position.y, z: TRACK.railEnd },
  ];
}

/**
 * The flat tray that ends the going flight, the turn (a quarter circle, a straight across and a quarter circle, falling all
 * the way) and the tray that starts the returning flight.
 */
export function turnPath(list: readonly Bar[]): Vec3Like[] {
  const last = list[FLIGHT - 1] as Bar;
  const r = TRACK.corner;
  const n = TRACK.cornerSteps;
  const flat: Vec3Like[] = [
    { x: X_GO, y: TRAY_A_Y, z: departureEdge(last) },
    { x: X_GO, y: TRAY_A_Y, z: TRACK.turnStart },
  ];
  // The turn in the plane first, then its fall spread along its length.
  const plan: { x: number; z: number }[] = [];
  for (let k = 1; k <= n; k++) {
    const a = ((k / n) * Math.PI) / 2;
    plan.push({ x: X_GO - r + r * Math.cos(a), z: TRACK.turnStart - r * Math.sin(a) });
  }
  for (let k = 0; k <= n; k++) {
    const b = ((k / n) * Math.PI) / 2;
    plan.push({ x: X_BACK + r - r * Math.sin(b), z: TRACK.turnStart - r * Math.cos(b) });
  }
  const start = { x: X_GO, z: TRACK.turnStart };
  const lengths: number[] = [];
  let total = 0;
  plan.forEach((p, i) => {
    const from = i === 0 ? start : (plan[i - 1] as { x: number; z: number });
    total += Math.hypot(p.x - from.x, p.z - from.z);
    lengths.push(total);
  });
  const turn = plan.map((p, i) => ({ x: p.x, y: TRAY_A_Y - TRACK.turnDrop * ((lengths[i] as number) / total), z: p.z }));
  return [...flat, ...turn, { x: X_BACK, y: TRAY_B_Y, z: TRACK.trayBEnd }];
}

/** The last tray, from the end of the returning flight to the standard rail. */
export function exitTray(list: readonly Bar[]): Vec3Like[] {
  const last = list[BAR_COUNT - 1] as Bar;
  return [
    { x: X_BACK, y: EXIT.position.y, z: departureEdge(last) },
    { x: X_BACK, y: EXIT.position.y, z: TRACK.trayCEnd },
  ];
}

/** The standard rail that carries the marble to the exit port. */
export function exitPath(): Vec3Like[] {
  return [
    { x: X_BACK, y: EXIT.position.y, z: TRACK.exitRail },
    { x: X_BACK, y: EXIT.position.y, z: EXIT.position.z },
  ];
}
