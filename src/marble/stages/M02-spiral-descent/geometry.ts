import { stageLayout } from "../../layout";
import { cageTrack, spiralTrack } from "./helix";
import type { SpiralParams, TrackPoint } from "./helix";

/** The stage as the machine plan has it: its volumes, its two ports and its transit budget (`src/marble/layout.ts`). */
export const LAYOUT = stageLayout("M02");

/**
 * The shape of the descent. A marble on the standard rail cannot be pushed past about 1 m/s (Rapier caps how fast a ball
 * spins), and a rail that must drop 1.4 m and turn three times within the 8 s budget has to be tight: the helix is 0.1 m in
 * radius and the rail falls steeply, held by a cage of upper rods. The straight run at the end brakes the marble to a speed
 * inside the port range. The numbers were tuned in the headless harness (`M02.test.ts`).
 */
export const SPIRAL: SpiralParams = {
  entry: LAYOUT.entry.position,
  exit: LAYOUT.exit.position,
  radius: 0.1,
  bend: 0.4,
  step: (6 * Math.PI) / 180,
  feedPiece: 0.6,
  feedSlope: 0.18,
  handover: 1.8,
  exitRun: 0.5,
  exitSlope: 0.12,
  exitPiece: 0.05,
  exitCoast: 0.15,
  speed: 0.9,
};

/**
 * The rail runs this far past each port, level and straight, so that the joint with the neighbouring stage's rail lies
 * under no marble that is still settling (a marble that crosses a joint of two rails sometimes hops).
 */
export const OVERLAP = 0.12;
/** Metres of cage left off the entry end, so that the marble arrives on the open standard rail. The cage ends at the exit port. */
export const CAGE_MARGIN = 0.2;
/** Play between the marble and the rods of the cage (m). A little more and a fast marble can climb out of it. */
export const CAGE_CLEARANCE = 0.003;

const run = spiralTrack(SPIRAL);
const first = run[0] as TrackPoint;
const last = run[run.length - 1] as TrackPoint;
export const TRACK: readonly TrackPoint[] = [
  { x: first.x + OVERLAP, y: first.y, z: first.z, bank: 0 },
  ...run,
  { x: last.x, y: last.y, z: last.z + OVERLAP, bank: 0 },
];
export const CAGE: readonly TrackPoint[] = cageTrack(TRACK, CAGE_MARGIN + OVERLAP, CAGE_CLEARANCE, OVERLAP);
/** Axis of the helix in the plan (x, z). */
export const AXIS = { x: SPIRAL.exit.x - SPIRAL.radius, z: SPIRAL.exit.z - SPIRAL.exitRun } as const;
