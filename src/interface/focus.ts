/**
 * Inspect geometry: where the camera may stand to look at one exhibit or stage, and how it orbits. Pure maths, so it runs
 * in Node. An exhibit is orbited only inside the clear camera arc of its plinth (`Plinth.view`), so the camera never
 * meets a wall, a neighbour or a plinth; a stage is orbited outside the machine and inside the mezzanine railing.
 */
import type { Sphere } from "three";
import { CAMERA, HALL_HEIGHT, MACHINE, MEZZANINE, plinthOf } from "../layout";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** The orbit: `yaw` is the angle round the target away from the arc's centre, `distance` is horizontal. */
export interface OrbitState {
  yaw: number;
  distance: number;
  pitch: number;
}

export interface Focus {
  /** What the camera looks at. */
  readonly target: Vec3;
  /** World direction (atan2(z, x)) from the target to the middle of the camera's arc. */
  readonly centre: number;
  /** The camera may swing this far each side of the centre, in radians. */
  readonly halfSpan: number;
  readonly distanceMin: number;
  readonly distanceMax: number;
  readonly pitchMin: number;
  readonly pitchMax: number;
  /** Stages only: the camera is kept this far from the machine axis, outside the machine and inside the railing. */
  readonly ring: { readonly min: number; readonly max: number } | null;
  /** The camera stays between these heights (the floor and the ceiling or dome). */
  readonly height: { readonly min: number; readonly max: number };
  readonly start: OrbitState;
}

const DEG = Math.PI / 180;
/** The clear arc is measured on a 1° grid; stay one step inside its ends. */
const ARC_MARGIN = 1 * DEG;
const STAGE_HALF_SPAN = 70 * DEG;
const PITCH_MIN = 0;
const PITCH_MAX = 50 * DEG;
const STAGE_PITCH_MIN = -15 * DEG;
const START_PITCH = 12 * DEG;
const RING_MIN = MACHINE.radius + 0.6;
const RING_MAX = MEZZANINE.railingRadius - 0.6;
const STAGE_HEIGHT = { min: 0.8, max: MACHINE.height - 0.5 } as const;
const HALL_CAMERA_HEIGHT = { min: 0.5, max: HALL_HEIGHT - CAMERA.clearance } as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The focus for an exhibit: its plinth top and the whole assembled box, seen from its clear arc. */
export function exhibitFocus(id: string): Focus | undefined {
  const p = plinthOf(id);
  if (p === undefined) return undefined;
  const { radiusMin, radiusMax } = p.view;
  return {
    target: { x: p.x, y: p.plinth.height + p.sizeLimit.assembled.height / 2, z: p.z },
    centre: p.view.yaw,
    halfSpan: Math.max(0, (p.view.spanDeg / 2) * DEG - ARC_MARGIN),
    distanceMin: radiusMin,
    distanceMax: radiusMax,
    pitchMin: PITCH_MIN,
    pitchMax: PITCH_MAX,
    ring: null,
    height: HALL_CAMERA_HEIGHT,
    start: { yaw: 0, distance: (radiusMin + radiusMax) / 2, pitch: START_PITCH },
  };
}

/**
 * The focus for a stage. `bounds` is the stage's bounding sphere once it is built; a stage that is not built is
 * looked at as the whole machine, which is where it will be.
 */
export function stageFocus(bounds: Sphere | undefined): Focus {
  const centre = bounds?.center ?? { x: MACHINE.x, y: MACHINE.height / 2, z: MACHINE.z };
  const radius = bounds?.radius ?? MACHINE.radius;
  const outward = Math.hypot(centre.x - MACHINE.x, centre.z - MACHINE.z) < 0.5 ? Math.PI / 2 : Math.atan2(centre.z - MACHINE.z, centre.x - MACHINE.x);
  const min = 2 * radius + 0.5;
  const max = 2 * radius + 4;
  return {
    target: { x: centre.x, y: centre.y, z: centre.z },
    centre: outward,
    halfSpan: STAGE_HALF_SPAN,
    distanceMin: min,
    distanceMax: max,
    pitchMin: STAGE_PITCH_MIN,
    pitchMax: PITCH_MAX,
    ring: { min: RING_MIN, max: RING_MAX },
    height: STAGE_HEIGHT,
    start: { yaw: 0, distance: (min + max) / 2, pitch: START_PITCH },
  };
}

/** Keeps an orbit inside the focus's limits. */
export function clampOrbit(focus: Focus, state: OrbitState): OrbitState {
  return {
    yaw: clamp(state.yaw, -focus.halfSpan, focus.halfSpan),
    distance: clamp(state.distance, focus.distanceMin, focus.distanceMax),
    pitch: clamp(state.pitch, focus.pitchMin, focus.pitchMax),
  };
}

/** The camera position for an orbit. Horizontal distance is fixed by the clear arc; pitch only lifts the camera. */
export function cameraPosition(focus: Focus, state: OrbitState): Vec3 {
  const s = clampOrbit(focus, state);
  const angle = focus.centre + s.yaw;
  let x = focus.target.x + s.distance * Math.cos(angle);
  let z = focus.target.z + s.distance * Math.sin(angle);
  const y = clamp(focus.target.y + s.distance * Math.tan(s.pitch), focus.height.min, focus.height.max);
  if (focus.ring !== null) {
    const r = Math.hypot(x - MACHINE.x, z - MACHINE.z);
    const kept = clamp(r, focus.ring.min, focus.ring.max);
    if (r < 1e-6) {
      x = MACHINE.x + kept * Math.cos(angle);
      z = MACHINE.z + kept * Math.sin(angle);
    } else if (kept !== r) {
      x = MACHINE.x + ((x - MACHINE.x) / r) * kept;
      z = MACHINE.z + ((z - MACHINE.z) / r) * kept;
    }
  }
  return { x, y, z };
}
