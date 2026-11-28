import type { Box3, Port } from "./types";

/**
 * The plan of the marble machine (spec section 5; M01-M30): where every stage sits inside the reserved machine cylinder,
 * the port that joins it to the next stage, how long a marble spends in it and what it must be able to take. Stage
 * directories build their mechanisms inside these volumes and on these ports; they do not move them.
 *
 * Coordinates are metres, x east, z south, y up, the machine's axis at the origin. The machine is 12 m tall and 5 m in radius.
 *
 * The plan is a descent that climbs back up: M01 lifts a marble from the floor (0.3 m) to the top (11.5 m); every other stage
 * lets it fall, except the lifts of M10 (1.5 m), M15 (1 m), M21 (1 m), M23 (1.5 m) and M25 (2 m). The descent of the others
 * therefore adds up to the rise of all six, and M30 ends where M01 begins.
 *
 * Horizontally the stages fill cells around the axis, in a ring of tiles with a hollow core, so that each stage can be seen
 * from outside the machine. M02's helix is the only stage in the core, high above the tiles. Volumes of stages that are not
 * neighbours in the chain never overlap; neighbours meet at their shared port.
 *
 * Time. A lap is timed from a marble's entry to M01 to the moment the M30 magazine lets it go again. `budget` is the time
 * a stage takes in a normal lap (they add to 180 s) and `worstCase` the longest a marble may be held there when the holding
 * stages are at their slowest (the lap is then 300 s at most). The start-up wait of the eleven marbles in the M30 magazine
 * (released 5 s apart) is not part of any lap.
 */

/** Headings of travel at a port, as atan2(dz, dx). */
const EAST = 0;
const SOUTH = Math.PI / 2;
const WEST = Math.PI;
const NORTH = -Math.PI / 2;

const deg = (d: number): number => (d * Math.PI) / 180;

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box3 => ({
  min: { x: x0, y: y0, z: z0 },
  max: { x: x1, y: y1, z: z1 },
});

const port = (x: number, y: number, z: number, heading: number): Port => ({ position: { x, y, z }, heading });

/**
 * Where marbles can be seen from: the tour's follow shot (T72) and the stage stops (T42-T71) fly on a ring around the
 * machine, outside its geometry. `radius` leaves 1.5 m between the ring and the machine, `minHeight` is eye height on the
 * floor and `maxHeight` is below the dome.
 */
export const CAMERA_RING = { radius: 6.5, minHeight: 1.7, maxHeight: 11 } as const;

/** How marbles reach a stage: alone, queued behind a gate, in a burst of three (after M11) or in a pair (after M26). */
export type ArrivalPattern = "single" | "queued" | "burst3" | "pair";

export interface Arrival {
  readonly pattern: ArrivalPattern;
  /** Marbles that arrive together: 1, 2 for a pair, 3 for a burst. */
  readonly group: number;
  /** The longest time between the first and the last marble of a group (s). */
  readonly spread: number;
  /** The shortest time between two groups reaching the entry (s). */
  readonly spacing: number;
}

export interface StageLayout {
  readonly id: string;
  /** Everywhere a marble of this stage may be, inside the machine cylinder. */
  readonly volumes: readonly Box3[];
  /** Where marbles may wait: M09, M11, M13, M26 and M30 only. */
  readonly holdZones?: readonly Box3[];
  /** The port that the previous stage hands over at (M30's exit for M01). */
  readonly entry: Port;
  /** The port that this stage hands over at; the next stage's entry. */
  readonly exit: Port;
  /** Seconds a marble takes in a normal lap. */
  readonly budget: number;
  /** Seconds the longest stay may last (holding stages at their slowest). */
  readonly worstCase: number;
  /** The worst arrival at the entry. */
  readonly arrival: Arrival;
  /** The most marbles the stage may hold at once. */
  readonly capacity: number;
  /** A camera on the ring at this yaw (atan2(z, x) of its position) and height sees the stage's centre and ports. */
  readonly view: { readonly yaw: number; readonly height: number };
}

/** The ports in chain order: `JOINTS[i]` is the exit of stage i and the entry of stage i + 1; the last feeds M01. */
const JOINTS: readonly Port[] = [
  port(3.4, 11.5, 0, WEST), // M01 to M02
  port(1.6, 10.1, 0, SOUTH), // M02 to M03
  port(2.925, 9.6, 0, NORTH), // M03 to M04
  port(1.975, 9, 0, SOUTH), // M04 to M05
  port(2.925, 8.1, 0, NORTH), // M05 to M06
  port(1.975, 6.9, 0, SOUTH), // M06 to M07
  port(2.925, 6.2, 0, NORTH), // M07 to M08
  port(1.975, 5.4, 0, SOUTH), // M08 to M09
  port(2.925, 5.1, 1.5, SOUTH), // M09 to M10
  port(1.5, 6.6, 1.875, WEST), // M10 to M11
  port(0, 6.1, 2.625, WEST), // M11 to M12
  port(-1.5, 5.4, 1.875, WEST), // M12 to M13
  port(-1.875, 5.4, 1.5, NORTH), // M13 to M14
  port(-2.625, 4.8, 0, NORTH), // M14 to M15
  port(-3, 5.8, -0.375, WEST), // M15 to M16
  port(-4.125, 5.1, 0, SOUTH), // M16 to M17
  port(-3.375, 4.5, 0, NORTH), // M17 to M18
  port(-4.125, 4, 0, SOUTH), // M18 to M19
  port(-3, 3.2, 1.125, EAST), // M19 to M20
  port(-2.625, 2.9, 0, NORTH), // M20 to M21
  port(-1.875, 3.9, -1.5, NORTH), // M21 to M22
  port(-1.5, 3.1, -2.625, EAST), // M22 to M23
  port(-0.375, 4.6, -3, NORTH), // M23 to M24
  port(0, 3.7, -4.125, EAST), // M24 to M25
  port(1.5, 5.7, -1.975, EAST), // M25 to M26
  port(1.975, 4.5, -1.5, SOUTH), // M26 to M27
  port(2.925, 3.8, 0, SOUTH), // M27 to M28
  port(1.975, 3, 1.5, SOUTH), // M28 to M29
  port(3.4, 1.9, 1.8, EAST), // M29 to M30
  port(4, 0.3, 0.7, NORTH), // M30 to M01
];

type StageRecord = Omit<StageLayout, "entry" | "exit">;

const RECORDS: readonly StageRecord[] = [
  {
    id: "M01",
    volumes: [box(3.4, 0, -0.7, 4.5, 11.8, 0.7)],
    budget: 28,
    worstCase: 31,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 5 },
    capacity: 7,
    view: { yaw: deg(0), height: 6 },
  },
  {
    id: "M02",
    volumes: [box(-1.8, 9.9, -1.8, 1.8, 11.75, 1.8), box(1.8, 11.2, -0.5, 3.4, 11.75, 0.5)],
    budget: 8,
    worstCase: 9,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 5 },
    capacity: 2,
    view: { yaw: deg(20), height: 10.75 },
  },
  {
    id: "M03",
    volumes: [box(1.5, 9.4, 0, 3.4, 10.35, 1.5)],
    budget: 4,
    worstCase: 4.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 5 },
    capacity: 1,
    view: { yaw: deg(35), height: 9.75 },
  },
  {
    id: "M04",
    volumes: [box(1.5, 8.8, -1.5, 3.4, 9.85, 0)],
    budget: 5,
    worstCase: 5.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 5 },
    capacity: 2,
    view: { yaw: deg(35), height: 9.25 },
  },
  {
    id: "M05",
    volumes: [box(1.5, 7.6, 0, 3.4, 9.3, 1.5)],
    budget: 4,
    worstCase: 4.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 5 },
    capacity: 1,
    view: { yaw: deg(35), height: 8.5 },
  },
  {
    id: "M06",
    volumes: [box(1.5, 6.7, -1.5, 3.4, 8.4, 0)],
    budget: 7,
    worstCase: 8,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 5 },
    capacity: 2,
    view: { yaw: deg(35), height: 7.5 },
  },
  {
    id: "M07",
    volumes: [box(1.5, 5.9, 0, 3.4, 7.2, 1.5)],
    budget: 6,
    worstCase: 7,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 4,
    view: { yaw: deg(160), height: 6.5 },
  },
  {
    id: "M08",
    volumes: [box(1.5, 5.2, -1.5, 3.4, 6.45, 0)],
    budget: 5,
    worstCase: 5.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 3,
    view: { yaw: deg(155), height: 6 },
  },
  {
    id: "M09",
    volumes: [box(1.5, 4.9, 0, 3.4, 5.65, 1.5)],
    holdZones: [box(1.5, 5, 0, 3.4, 5.6, 1.5)],
    budget: 5,
    worstCase: 20,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 6,
    view: { yaw: deg(20), height: 5.25 },
  },
  {
    id: "M10",
    volumes: [box(1.5, 4.9, 1.5, 3.4, 6.8, 3.4)],
    budget: 8,
    worstCase: 9,
    arrival: { pattern: "queued", group: 1, spread: 0, spacing: 2 },
    capacity: 5,
    view: { yaw: deg(10), height: 5.75 },
  },
  {
    id: "M11",
    volumes: [box(0, 5.9, 1.5, 1.5, 6.85, 3)],
    holdZones: [box(0, 6, 1.5, 1.5, 6.8, 3)],
    budget: 7,
    worstCase: 25,
    arrival: { pattern: "queued", group: 1, spread: 0, spacing: 2 },
    capacity: 4,
    view: { yaw: deg(65), height: 6.25 },
  },
  {
    id: "M12",
    volumes: [box(-1.5, 5.1, 1.5, 0, 6.6, 3)],
    budget: 4,
    worstCase: 4.5,
    arrival: { pattern: "burst3", group: 3, spread: 1, spacing: 4 },
    capacity: 6,
    view: { yaw: deg(50), height: 5.75 },
  },
  {
    id: "M13",
    volumes: [box(-3.4, 5.2, 1.5, -1.5, 5.65, 3.4)],
    holdZones: [box(-3.4, 5.3, 1.5, -1.5, 5.65, 3.4)],
    budget: 5,
    worstCase: 25,
    arrival: { pattern: "burst3", group: 3, spread: 1, spacing: 4 },
    capacity: 6,
    view: { yaw: deg(100), height: 5.5 },
  },
  {
    id: "M14",
    volumes: [box(-3, 4.6, 0, -1.5, 5.65, 1.5)],
    budget: 4,
    worstCase: 4.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 3,
    view: { yaw: deg(100), height: 5 },
  },
  {
    id: "M15",
    volumes: [box(-3, 4.6, -1.5, -1.5, 6.05, 0)],
    budget: 7,
    worstCase: 8,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 4,
    view: { yaw: deg(235), height: 5.25 },
  },
  {
    id: "M16",
    volumes: [box(-4.5, 4.9, -1.5, -3, 6.05, 0)],
    budget: 4,
    worstCase: 4.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 3,
    view: { yaw: deg(130), height: 5.5 },
  },
  {
    id: "M17",
    volumes: [box(-4.5, 4.3, 0, -3, 5.35, 1.5)],
    budget: 5,
    worstCase: 5.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 3,
    view: { yaw: deg(85), height: 4.75 },
  },
  {
    id: "M18",
    volumes: [box(-4.5, 3.7, -1.5, -3, 4.9, 0)],
    budget: 3,
    worstCase: 3.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 2,
    view: { yaw: deg(65), height: 4.25 },
  },
  {
    id: "M19",
    volumes: [box(-4.5, 3, 0, -3, 4.25, 1.5)],
    budget: 5,
    worstCase: 5.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 3,
    view: { yaw: deg(25), height: 3.5 },
  },
  {
    id: "M20",
    volumes: [box(-3, 2.7, 0, -1.5, 3.45, 1.5)],
    budget: 5,
    worstCase: 5.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 3,
    view: { yaw: deg(55), height: 3 },
  },
  {
    id: "M21",
    volumes: [box(-3, 2.6, -1.5, -1.5, 4.6, 0)],
    budget: 4,
    worstCase: 4.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 3,
    view: { yaw: deg(50), height: 3.5 },
  },
  {
    id: "M22",
    volumes: [box(-3.4, 2.9, -3.4, -1.5, 4.3, -1.5)],
    budget: 4,
    worstCase: 4.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 3,
    view: { yaw: deg(195), height: 3.5 },
  },
  {
    id: "M23",
    volumes: [box(-1.5, 2.9, -3, 0, 4.85, -1.5)],
    budget: 7,
    worstCase: 8,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 4,
    view: { yaw: deg(75), height: 3.75 },
  },
  {
    id: "M24",
    volumes: [box(-1.5, 3.4, -4.5, 0, 5, -3)],
    budget: 5,
    worstCase: 5.5,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 3,
    view: { yaw: deg(210), height: 4.25 },
  },
  {
    id: "M25",
    volumes: [box(0, 3.5, -4.5, 1.5, 5.95, -1.5)],
    budget: 9,
    worstCase: 10,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 5,
    view: { yaw: deg(80), height: 4.75 },
  },
  {
    id: "M26",
    volumes: [box(1.5, 4.3, -3.4, 3.4, 5.95, -1.5)],
    holdZones: [box(1.5, 4.4, -3.4, 3.4, 5.9, -1.5)],
    budget: 5,
    worstCase: 25,
    arrival: { pattern: "single", group: 1, spread: 0, spacing: 2 },
    capacity: 3,
    view: { yaw: deg(285), height: 5 },
  },
  {
    id: "M27",
    volumes: [box(1.5, 3.6, -1.5, 3.4, 4.75, 0)],
    budget: 5,
    worstCase: 5.5,
    arrival: { pattern: "pair", group: 2, spread: 1, spacing: 4 },
    capacity: 4,
    view: { yaw: deg(35), height: 4.25 },
  },
  {
    id: "M28",
    volumes: [box(1.5, 2.8, 0, 3.4, 4.05, 1.5)],
    budget: 4,
    worstCase: 4.5,
    arrival: { pattern: "pair", group: 2, spread: 1, spacing: 4 },
    capacity: 4,
    view: { yaw: deg(35), height: 3.5 },
  },
  {
    id: "M29",
    volumes: [box(1.5, 1.7, 1.5, 3.4, 3.25, 3.4)],
    budget: 3,
    worstCase: 3.5,
    arrival: { pattern: "pair", group: 2, spread: 1, spacing: 4 },
    capacity: 2,
    view: { yaw: deg(5), height: 2.5 },
  },
  {
    id: "M30",
    volumes: [box(3.4, 0.1, 0.7, 4.5, 2.15, 2.1)],
    holdZones: [box(3.4, 0.1, 0.7, 4.5, 0.9, 2.1)],
    budget: 5,
    worstCase: 15,
    arrival: { pattern: "pair", group: 2, spread: 1, spacing: 4 },
    capacity: 12,
    view: { yaw: deg(0), height: 1.75 },
  },
];

/** The 30 stages in order, M01 first. */
export const STAGE_LAYOUT: readonly StageLayout[] = RECORDS.map((r, i) => ({
  ...r,
  entry: JOINTS[(i + JOINTS.length - 1) % JOINTS.length] as Port,
  exit: JOINTS[i] as Port,
}));

export function stageLayout(id: string): StageLayout {
  const found = STAGE_LAYOUT.find((s) => s.id === id);
  if (found === undefined) throw new Error(`${id} is not a marble machine stage`);
  return found;
}

/** Height gained (positive) or lost (negative) between the entry and the exit of a stage (m). */
export function stageRise(layout: StageLayout): number {
  return layout.exit.position.y - layout.entry.position.y;
}

/** The normal lap: the sum of the stage budgets (s). */
export function lapBudget(): number {
  return STAGE_LAYOUT.reduce((sum, s) => sum + s.budget, 0);
}

/** The slowest lap the table allows (s). */
export function worstCaseLap(): number {
  return STAGE_LAYOUT.reduce((sum, s) => sum + s.worstCase, 0);
}
