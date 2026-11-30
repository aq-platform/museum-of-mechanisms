/** The gear trains of the orrery: pure data, no Three.js. Each planet has one compound train off Earth's shaft. */

export const PLANET_IDS = ["mercury", "venus", "mars", "jupiter", "saturn"] as const;
export type PlanetId = (typeof PLANET_IDS)[number];

/**
 * One planet's train. The drive gear `a` sits on Earth's main shaft and meshes with `b` on a counter shaft; `c` turns with
 * `b` and meshes with `e`, which sits on the planet's tube. Both meshes share one module, so both pairs have the same
 * centre distance and a + b = c + e. Two external meshes keep the planet turning the same way as Earth.
 */
export interface Train {
  readonly id: PlanetId;
  /** Sidereal orbital period in days, the real value the train approximates. */
  readonly days: number;
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly e: number;
}

/** Earth's sidereal year in days. Every period ratio is taken against it. */
export const EARTH_DAYS = 365.256;

/** Module of every gear in the orrery, metres. */
export const MODULE = 0.004;

export const TRAINS: readonly Train[] = [
  { id: "mercury", days: 87.969, a: 37, b: 22, c: 42, e: 17 },
  { id: "venus", days: 224.701, a: 21, b: 21, c: 26, e: 16 },
  { id: "mars", days: 686.98, a: 17, b: 28, c: 21, e: 24 },
  { id: "jupiter", days: 4332.589, a: 18, b: 62, c: 18, e: 62 },
  { id: "saturn", days: 10759.22, a: 16, b: 90, c: 17, e: 89 },
];

/** Real period of the planet divided by Earth's. */
export function realRatio(train: Train): number {
  return train.days / EARTH_DAYS;
}

/** The planet's turns per Earth turn that the tooth counts give: (a / b) × (c / e). */
export function trainRatio(train: Train): number {
  return (train.a * train.c) / (train.b * train.e);
}

export function trainOf(id: PlanetId): Train {
  const train = TRAINS.find((t) => t.id === id);
  if (train === undefined) throw new RangeError(`no train for ${id}`);
  return train;
}
