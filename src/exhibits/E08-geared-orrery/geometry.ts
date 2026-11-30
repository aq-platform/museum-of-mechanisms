/** Where everything sits in the orrery, in metres from the centre of the plinth top. Pure numbers, no Three.js. */
import { MODULE, TRAINS } from "./train";
import type { PlanetId, Train } from "./train";

export const GEAR_THICKNESS = 0.02;
export const SHAFT_RADIUS = 0.006;
export const BASE_TOP = 0.12;
export const CASE_RADIUS = 0.48;
export const CASE_TOP = 0.86;
export const SHAFT_TOP = 1.95;
export const SUN_HEIGHT = 2.13;

/** Height of the first-stage (a, b) layers, lowest first. Mercury's large drive gear goes lowest so no shaft passes through it. */
export const STAGE_ONE_ORDER: readonly PlanetId[] = ["mercury", "venus", "mars", "jupiter", "saturn"];
/**
 * Height of the second-stage (c, e) layers, lowest first. The planets with the smallest e gear sit lowest, so they have the
 * innermost tube and the highest arm, and no counter shaft passes through a large gear.
 */
export const STAGE_TWO_ORDER: readonly PlanetId[] = ["venus", "mercury", "mars", "jupiter", "saturn"];
const STAGE_ONE_FIRST = 0.16;
const STAGE_TWO_FIRST = 0.5;
const LAYER_PITCH = 0.05;

export interface Place {
  readonly train: Train;
  /** Direction of the counter shaft from the main axis, rad, in the plane of the gears. */
  readonly axis: number;
  /** Distance from the main axis to the counter shaft: (a + b) × module / 2. */
  readonly distance: number;
  /** Heights of the a/b layer and the c/e layer. */
  readonly stageOne: number;
  readonly stageTwo: number;
  /** Radius of the tube carrying the e gear and the arm. Inner tubes are thinner and reach higher. */
  readonly tubeRadius: number;
  readonly armHeight: number;
  /** Radius of the planet's orbit and of its bead. */
  readonly orbit: number;
  readonly bead: number;
}

const AXES: Readonly<Record<PlanetId, number>> = { mercury: 102, venus: 157, mars: 227, jupiter: 305, saturn: 20 };
const ORBITS: Readonly<Record<PlanetId, number>> = { mercury: 0.32, venus: 0.52, mars: 0.92, jupiter: 1.1, saturn: 1.26 };
const BEADS: Readonly<Record<PlanetId, number>> = { mercury: 0.03, venus: 0.04, mars: 0.035, jupiter: 0.075, saturn: 0.055 };
/** Arm heights, from the innermost tube (the highest) down. */
const ARM_HEIGHTS = [1.8, 1.65, 1.5, 1.35, 1.2] as const;

export const EARTH_ORBIT = 0.72;
export const EARTH_BEAD = 0.045;
export const EARTH_ARM_HEIGHT = SHAFT_TOP;

function build(train: Train): Place {
  const one = STAGE_ONE_ORDER.indexOf(train.id);
  const two = STAGE_TWO_ORDER.indexOf(train.id);
  return {
    train,
    axis: (AXES[train.id] * Math.PI) / 180,
    distance: ((train.a + train.b) * MODULE) / 2,
    stageOne: STAGE_ONE_FIRST + one * LAYER_PITCH,
    stageTwo: STAGE_TWO_FIRST + two * LAYER_PITCH,
    tubeRadius: 0.011 + two * 0.005,
    armHeight: ARM_HEIGHTS[two] as number,
    orbit: ORBITS[train.id],
    bead: BEADS[train.id],
  };
}

export const PLACES: readonly Place[] = TRAINS.map(build);

export function placeOf(id: PlanetId): Place {
  const place = PLACES.find((p) => p.train.id === id);
  if (place === undefined) throw new RangeError(`no place for ${id}`);
  return place;
}

/** Outside radius of a gear's teeth, metres. */
export function tipRadius(teeth: number): number {
  return (teeth * MODULE) / 2 + MODULE;
}

/** Position of the counter shaft in the plane of the gears (x, y), metres. */
export function counterPosition(place: Place): { x: number; y: number } {
  return { x: place.distance * Math.cos(place.axis), y: place.distance * Math.sin(place.axis) };
}

/**
 * The smallest gap between any counter shaft and a gear it passes, metres. A shaft runs from its first layer up to its second
 * layer, so it crosses the layers of every other planet lying between them. Negative means a shaft pierces a gear.
 */
export function shaftClearance(): number {
  let worst = Infinity;
  for (const j of PLACES) {
    const pj = counterPosition(j);
    for (const k of PLACES) {
      if (k === j) continue;
      const pk = counterPosition(k);
      const gap = Math.hypot(pj.x - pk.x, pj.y - pk.y);
      if (k.stageOne > j.stageOne) {
        worst = Math.min(worst, j.distance - tipRadius(k.train.a) - SHAFT_RADIUS, gap - tipRadius(k.train.b) - SHAFT_RADIUS);
      }
      if (k.stageTwo < j.stageTwo) {
        worst = Math.min(worst, j.distance - tipRadius(k.train.e) - SHAFT_RADIUS, gap - tipRadius(k.train.c) - SHAFT_RADIUS);
      }
    }
  }
  return worst;
}
