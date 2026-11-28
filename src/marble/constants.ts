/** Numbers every stage of the marble machine shares (spec section 5). SI units. */

export const MARBLE_COUNT = 12;
/** Marbles that start in the M30 magazine. */
export const MAGAZINE_MARBLES = 11;
/** Marbles that start seated in M13. */
export const SEATED_MARBLES = 1;

/** The stage that feeds M01: a marble that passes its exit has completed a lap. */
export const LAP_STAGE = "M30";

/** A 25 mm steel ball. */
export const MARBLE = {
  radius: 0.0125,
  /** kg/m³, steel. */
  density: 7850,
} as const;

/** Mass of one marble in kilograms. */
export const MARBLE_MASS = (4 / 3) * Math.PI * MARBLE.radius ** 3 * MARBLE.density;

/** Friction and restitution are fixed for marbles and for every surface a stage builds with the helpers. */
export const SURFACE = { friction: 0.4, restitution: 0.35 } as const;

export const GRAVITY = 9.81;

/** The port standard: horizontal, on the standard rail, at a speed in this range (m/s). */
export const PORT_SPEED = { min: 0.3, max: 0.8 } as const;

/** A marble counts as crossing a port when it passes within this distance of the port point sideways and up or down (m). */
export const PORT_TOLERANCE = { lateral: 0.04, vertical: 0.05 } as const;

/** A marble outside every stage volume for this long is lost (s). */
export const LOST_AFTER = 1;

/** A marble that has not moved for this long outside a hold zone is stuck (s). */
export const STUCK_AFTER = 15;
/** Moving means going further than this from where the marble was last anchored (m). */
export const STUCK_DISTANCE = 0.01;

/** Stages that may declare hold zones, where marbles legitimately wait. */
export const HOLD_ZONE_STAGES: readonly string[] = ["M09", "M11", "M13", "M26", "M30"];

/**
 * Rapier's tolerances assume objects about a metre across. Scaled to the marble, and with no predictive contacts, a marble
 * rolls over the joints between rail segments with little loss; at the defaults each joint costs it a few percent of its speed.
 */
export const WORLD = { lengthUnit: 2 * MARBLE.radius, predictionDistance: 0 } as const;
