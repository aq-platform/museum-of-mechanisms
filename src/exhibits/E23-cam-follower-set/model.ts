import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

const TAU = 2 * Math.PI;

export type CamId = "eccentric" | "snail" | "heart" | "dwell";
export const CAM_IDS: readonly CamId[] = ["eccentric", "snail", "heart", "dwell"];

/** Radius of the base circle every cam shares, in metres: the follower's lowest point. */
export const BASE_RADIUS = 0.075;
/** Lift of the snail, heart and dwell cams, in metres. */
export const SNAIL_STROKE = 0.06;
export const HEART_STROKE = 0.06;
export const DWELL_STROKE = 0.05;
export const ECCENTRICITY_MIN = 0.01;
export const ECCENTRICITY_MAX = 0.04;
export const ECCENTRICITY_DEFAULT = 0.03;
export const SPEED_MIN = 0.5;
export const SPEED_MAX = 6;
export const SPEED_DEFAULT = 2;
/** Vertices round each cam outline (every half degree), and bins of the follower displacement diagram (every degree). */
export const OUTLINE_SAMPLES = 720;
export const DIAGRAM_BINS = 360;
/** The most a follower's lift may differ from the cam profile, in metres. */
export const LIFT_TOLERANCE = 1e-4;
/** The most a measured stroke may differ from the designed stroke once the diagram is complete, in metres. */
export const STROKE_TOLERANCE = 5e-4;

const OUTLINE_STEP = TAU / OUTLINE_SAMPLES;
const BIN_STEP = TAU / DIAGRAM_BINS;
/** Dwell cam: rise over 0-120°, dwell high to 180°, return over 180-300°, dwell low to 360°. */
const DWELL_RISE_END = TAU / 3;
const DWELL_HIGH_END = Math.PI;
const DWELL_FALL_END = (5 * Math.PI) / 3;

/** Cam angles at which the follower reaches a landmark of its profile: the top, the drop, the apex, the start of a dwell. */
const LANDMARKS: Record<CamId, readonly number[]> = {
  eccentric: [0],
  snail: [0],
  heart: [Math.PI],
  dwell: [DWELL_RISE_END, DWELL_FALL_END],
};

const cycloid = (u: number): number => u - Math.sin(TAU * u) / TAU;

/**
 * The follower's lift above the base circle, in metres, when the cam has turned to `alpha` (radians, in [0, 2π)).
 * The closed form of each profile; the cams themselves are tabulated outlines that the follower rides.
 */
export function profileLift(id: CamId, alpha: number, eccentricity = ECCENTRICITY_DEFAULT): number {
  switch (id) {
    case "eccentric": {
      // A disc of radius base + e whose centre is e off the shaft: radius from the shaft e·cos α + √(R² − e² sin² α).
      const r = BASE_RADIUS + eccentricity;
      const s = eccentricity * Math.sin(alpha);
      return eccentricity * Math.cos(alpha) + Math.sqrt(r * r - s * s) - BASE_RADIUS;
    }
    case "snail":
      return (SNAIL_STROKE * alpha) / TAU;
    case "heart":
      return HEART_STROKE * (1 - Math.abs(alpha - Math.PI) / Math.PI);
    case "dwell":
      if (alpha < DWELL_RISE_END) return DWELL_STROKE * cycloid(alpha / DWELL_RISE_END);
      if (alpha < DWELL_HIGH_END) return DWELL_STROKE;
      if (alpha < DWELL_FALL_END) return DWELL_STROKE * (1 - cycloid((alpha - DWELL_HIGH_END) / (DWELL_FALL_END - DWELL_HIGH_END)));
      return 0;
  }
}

/** The outline of a cam as OUTLINE_SAMPLES + 1 lifts at every half degree. The last entry is the limit as α reaches 2π. */
function buildOutline(id: CamId, eccentricity: number): Float64Array {
  const table = new Float64Array(OUTLINE_SAMPLES + 1);
  for (let i = 0; i < OUTLINE_SAMPLES; i++) table[i] = profileLift(id, i * OUTLINE_STEP, eccentricity);
  // The snail's radial drop sits exactly on the seam: just before 2π it has reached its full lift.
  table[OUTLINE_SAMPLES] = id === "snail" ? SNAIL_STROKE : profileLift(id, 0, eccentricity);
  return table;
}

/** The follower's lift on a tabulated outline at `alpha` in [0, 2π). */
function ride(table: Float64Array, alpha: number): number {
  const x = alpha / OUTLINE_STEP;
  const i = Math.min(Math.floor(x), OUTLINE_SAMPLES - 1);
  const a = table[i] as number;
  return a + ((table[i + 1] as number) - a) * (x - i);
}

export interface CamState {
  readonly id: CamId;
  /** The cam outline: lifts above the base circle every half degree. */
  readonly outline: Float64Array;
  /** The follower's lift measured at each degree of cam angle; NaN until the cam has turned through it. */
  readonly diagram: Float64Array;
  /** The follower's lift now, in metres. */
  lift: number;
  /** The most the lift has ever differed from the closed-form profile, in metres. */
  error: number;
  filled: number;
  /** How many landmarks of its profile the follower has passed since the start. */
  beats: number;
}

export interface CamSetModel extends ExhibitModel {
  /** Cam shaft speed in rad/s. */
  speed: number;
  readonly eccentricity: number;
  setEccentricity(e: number): void;
  readonly cams: readonly CamState[];
  /** Cam angle in [0, 2π), and the follower sweep it makes the diagram's x axis. */
  readonly angle: number;
  readonly revolutions: number;
  /** Increases whenever an outline is rebuilt. */
  readonly revision: number;
}

export function createModel(rng: RngStream): CamSetModel {
  const cams: CamState[] = CAM_IDS.map((id) => ({
    id,
    outline: buildOutline(id, ECCENTRICITY_DEFAULT),
    diagram: new Float64Array(DIAGRAM_BINS).fill(NaN),
    lift: 0,
    error: 0,
    filled: 0,
    beats: 0,
  }));
  const eccentric = cams[0] as CamState;

  let eccentricity = ECCENTRICITY_DEFAULT;
  let start = rng.range(0, TAU);
  let total = start;
  let angle = start;
  let revisionNow = 0;

  function settle(): void {
    for (const cam of cams) cam.lift = ride(cam.outline, angle);
  }
  settle();

  function clearDiagram(cam: CamState): void {
    cam.diagram.fill(NaN);
    cam.filled = 0;
    cam.error = 0;
  }

  const m: CamSetModel = {
    speed: SPEED_DEFAULT,
    get eccentricity() {
      return eccentricity;
    },
    setEccentricity(e) {
      const next = Math.min(ECCENTRICITY_MAX, Math.max(ECCENTRICITY_MIN, e));
      if (next === eccentricity) return;
      eccentricity = next;
      eccentric.outline.set(buildOutline("eccentric", next));
      clearDiagram(eccentric);
      revisionNow++;
      settle();
    },
    cams,
    get angle() {
      return angle;
    },
    get revolutions() {
      return Math.floor((total - start) / TAU);
    },
    get revision() {
      return revisionNow;
    },
    step(dt) {
      const before = total;
      total += m.speed * dt;
      angle = total % TAU;
      const lastBin = Math.floor(before / BIN_STEP);
      const thisBin = Math.floor(total / BIN_STEP);
      for (const cam of cams) {
        const lift = ride(cam.outline, angle);
        cam.lift = lift;
        for (const at of LANDMARKS[cam.id]) if (Math.floor((before - at) / TAU) !== Math.floor((total - at) / TAU)) cam.beats++;
        const live = Math.abs(lift - profileLift(cam.id, angle, eccentricity));
        if (live > cam.error) cam.error = live;
        // The diagram is the follower's lift at each degree boundary the cam passes.
        for (let k = lastBin + 1; k <= thisBin; k++) {
          const bin = k % DIAGRAM_BINS;
          const a = bin * BIN_STEP;
          const measured = ride(cam.outline, a);
          if (Number.isNaN(cam.diagram[bin])) cam.filled++;
          cam.diagram[bin] = measured;
          const e = Math.abs(measured - profileLift(cam.id, a, eccentricity));
          if (e > cam.error) cam.error = e;
        }
      }
    },
    reset() {
      eccentricity = ECCENTRICITY_DEFAULT;
      eccentric.outline.set(buildOutline("eccentric", eccentricity));
      for (const cam of cams) {
        clearDiagram(cam);
        cam.beats = 0;
      }
      start = rng.range(0, TAU);
      total = start;
      angle = start;
      m.speed = SPEED_DEFAULT;
      revisionNow++;
      settle();
    },
    get metrics(): Metrics {
      const out: Record<string, number> = {
        camAngle: angle,
        camSpeed: m.speed,
        revolutions: m.revolutions,
        eccentricity,
        snailDrops: (cams[1] as CamState).beats,
        baseRadius: BASE_RADIUS,
        diagramCoverage: Math.min(...cams.map((c) => c.filled)) / DIAGRAM_BINS,
        maxLiftError: Math.max(...cams.map((c) => c.error)),
      };
      for (const cam of cams) {
        out[`${cam.id}Lift`] = cam.lift;
        out[`${cam.id}ProfileLift`] = profileLift(cam.id, angle, eccentricity);
        out[`${cam.id}Error`] = cam.error;
        out[`${cam.id}Stroke`] = designStroke(cam.id, eccentricity);
        out[`${cam.id}MeasuredStroke`] = measuredStroke(cam);
      }
      return out;
    },
    get criterion() {
      let worst = 0;
      let strokeOk = true;
      for (const cam of cams) {
        worst = Math.max(worst, cam.error);
        if (cam.filled === DIAGRAM_BINS) {
          if (Math.abs(measuredStroke(cam) - designStroke(cam.id, eccentricity)) > STROKE_TOLERANCE) strokeOk = false;
        }
      }
      const met = worst <= LIFT_TOLERANCE && strokeOk;
      return { met, detail: `largest lift error ${(worst * 1000).toFixed(4)} mm of ${(LIFT_TOLERANCE * 1000).toFixed(1)} mm, strokes ${strokeOk ? "match" : "differ"}` };
    },
  };
  return m;
}

/** The stroke seen in the diagram so far: the highest lift minus the lowest. */
function measuredStroke(cam: CamState): number {
  if (cam.filled === 0) return 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of cam.diagram) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return hi - lo;
}

/** The stroke each cam is designed to give, in metres. */
export function designStroke(id: CamId, eccentricity: number): number {
  switch (id) {
    case "eccentric":
      return 2 * eccentricity;
    case "snail":
      return SNAIL_STROKE;
    case "heart":
      return HEART_STROKE;
    case "dwell":
      return DWELL_STROKE;
  }
}
