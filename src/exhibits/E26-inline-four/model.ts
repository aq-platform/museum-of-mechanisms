import type { Metrics } from "../../core/registry";
import type { ExhibitModel } from "../types";

/**
 * A four-stroke inline-four, built from its own kinematics. The crankshaft turns at the controlled speed; the camshaft is
 * driven from it through a 20-tooth sprocket and a 40-tooth sprocket, so it turns at half crank speed. Pistons follow the
 * slider-crank equation. Valve lifts come from the cam lobes' profile at the camshaft's own angle, and each spark fires when
 * the distributor rotor on the camshaft passes that cylinder's contact. Nothing is read from a timetable: the stroke of each
 * cylinder is judged from the crank angle and compared with what the cam and distributor did.
 */

const TAU = 2 * Math.PI;
/** One four-stroke cycle is two crank turns. */
const CYCLE = 2 * TAU;
const deg = (d: number): number => (d * Math.PI) / 180;

export const CYLINDERS = 4;
/** The order the cylinders fire in. */
export const FIRING_ORDER: readonly number[] = [1, 3, 4, 2];

export const CRANK_TEETH = 20;
export const CAM_TEETH = 40;

/** Crank geometry, in metres at the scale of the cutaway. */
export const CRANK_RADIUS = 0.08;
export const ROD_LENGTH = 0.27;

/** Where each cylinder's power stroke begins in the 720° cycle (cylinder 1 is first). Gives the order 1-3-4-2. */
const FIRE_AT: readonly number[] = [0, 3 * Math.PI, Math.PI, 2 * Math.PI];
/** Crank pins sit 180° apart: cylinders 1 and 4 together, 2 and 3 together. */
const PIN_AT: readonly number[] = FIRE_AT.map((a) => a % TAU);

/** Valve events in cycle angle from the start of the power stroke (0 = top dead centre, firing). */
export const INTAKE_OPENS = deg(345);
export const INTAKE_CLOSES = deg(575);
export const EXHAUST_OPENS = deg(145);
export const EXHAUST_CLOSES = deg(375);

export const MAX_LIFT = 0.02;
/** Base circle of every cam lobe. */
export const CAM_BASE_RADIUS = 0.09;
/** Half the cam angle a lobe lifts its valve for: the duration in crank degrees halved twice. */
const LOBE_HALF_WIDTH = (INTAKE_CLOSES - INTAKE_OPENS) / 4;
/** Cam angle at which each cylinder's lobes peak. */
export const INTAKE_LOBE: readonly number[] = FIRE_AT.map((f) => ((f + (INTAKE_OPENS + INTAKE_CLOSES) / 2) / 2) % TAU);
export const EXHAUST_LOBE: readonly number[] = FIRE_AT.map((f) => ((f + (EXHAUST_OPENS + EXHAUST_CLOSES) / 2) / 2) % TAU);

export const SPEED_MIN = 3;
export const SPEED_MAX = 60;
export const SPEED_DEFAULT = TAU;
export const ADVANCE_MAX = 0.7;
export const ADVANCE_DEFAULT = deg(20);

export const STROKES = ["power", "exhaust", "intake", "compression"] as const;
export type Stroke = (typeof STROKES)[number];

const wrap = (x: number, period: number): number => x - period * Math.floor(x / period);
const wrapSigned = (x: number, period: number): number => x - period * Math.round(x / period);

/** Valve lift for a cam lobe whose peak is `gamma` radians behind the follower. Zero on the base circle. */
export function camLift(gamma: number): number {
  const g = wrapSigned(gamma, TAU);
  if (Math.abs(g) >= LOBE_HALF_WIDTH) return 0;
  return 0.5 * MAX_LIFT * (1 + Math.cos((Math.PI * g) / LOBE_HALF_WIDTH));
}

/** Height of a flat follower above the cam axis, and so the cam's support function at angle `gamma` from the nose. */
export function camHeight(gamma: number): number {
  return CAM_BASE_RADIUS + camLift(gamma);
}

/** The lobe outline for a flat follower: the envelope of the support function, in the lobe's own frame (nose along +y). */
export function camOutline(samples: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < samples; i++) {
    const g = wrapSigned((i / samples) * TAU, TAU);
    const h = camHeight(g);
    const slope = Math.abs(g) < LOBE_HALF_WIDTH ? -0.5 * MAX_LIFT * (Math.PI / LOBE_HALF_WIDTH) * Math.sin((Math.PI * g) / LOBE_HALF_WIDTH) : 0;
    out.push([h * Math.sin(g) + slope * Math.cos(g), h * Math.cos(g) - slope * Math.sin(g)]);
  }
  return out;
}

/** Height of the gudgeon pin above the crank axis for a crank pin at `angle` from top dead centre. */
export function pinHeight(angle: number): number {
  const s = CRANK_RADIUS * Math.sin(angle);
  return CRANK_RADIUS * Math.cos(angle) + Math.sqrt(ROD_LENGTH * ROD_LENGTH - s * s);
}

const TOP_PIN_HEIGHT = pinHeight(0);

export interface InlineFourModel extends ExhibitModel {
  /** Crankshaft speed in rad/s: the control. */
  crankSpeed: number;
  /** Ignition advance in radians of crank angle before top dead centre: the control. */
  sparkAdvance: number;
  /** Total crank and cam rotation, unwrapped, for the view. */
  readonly crankTotal: number;
  readonly camTotal: number;
  /** Crank pin angle from top dead centre of cylinder `c` (0-3). */
  pinAngle(c: number): number;
  pistonDrop(c: number): number;
  intakeLift(c: number): number;
  exhaustLift(c: number): number;
  stroke(c: number): Stroke;
  /** Cycle angle 0-4π of cylinder `c`: 0 is the start of its power stroke. */
  cyclePhase(c: number): number;
  /** Cam angle at which the distributor rotor meets the contact of cylinder `c`. */
  contactAngle(c: number): number;
  /** How many times each plug has fired. */
  readonly sparkCounts: readonly number[];
}

export function createModel(): InlineFourModel {
  let crankSpeed = SPEED_DEFAULT;
  let sparkAdvance = ADVANCE_DEFAULT;
  let crank = 0;
  let cam = 0;
  let measuredCrankSpeed = SPEED_DEFAULT;
  let measuredCamSpeed = SPEED_DEFAULT * (CRANK_TEETH / CAM_TEETH);
  const phase = new Float64Array(CYLINDERS);
  const pin = new Float64Array(CYLINDERS);
  const drop = new Float64Array(CYLINDERS);
  const intake = new Float64Array(CYLINDERS);
  const exhaust = new Float64Array(CYLINDERS);
  const sparkCounts: number[] = [0, 0, 0, 0];
  let recent: number[] = [];
  let sparkCount = 0;
  let lastSparkCylinder = 0;
  let lastSparkPhase = 0;
  let lastSparkLift = 0;
  let timingFaults = 0;
  let sparkFaults = 0;
  let orderFaults = 0;

  const contact = (c: number): number => ((FIRE_AT[c] as number) + CYCLE - sparkAdvance) / 2;

  const update = (): void => {
    for (let c = 0; c < CYLINDERS; c++) {
      phase[c] = wrap(crank - (FIRE_AT[c] as number), CYCLE);
      pin[c] = wrap(crank - (PIN_AT[c] as number), TAU);
      drop[c] = TOP_PIN_HEIGHT - pinHeight(pin[c] as number);
      intake[c] = camLift(cam - (INTAKE_LOBE[c] as number));
      exhaust[c] = camLift(cam - (EXHAUST_LOBE[c] as number));
    }
  };

  /** A valve must be open exactly through the part of the cycle its event angles name. */
  const timingOk = (lift: number, p: number, opens: number, closes: number): boolean => {
    // A lift below 1e-9 m is the first 0.0003 rad inside the event angle, so the closed test allows that much.
    if (lift > 1e-9) return p >= opens - 1e-6 && p <= closes + 1e-6;
    return p <= opens + 1e-3 || p >= closes - 1e-3;
  };

  const fire = (c: number, camAt: number, crankAt: number): void => {
    const p = wrap(crankAt - (FIRE_AT[c] as number), CYCLE);
    const lift = Math.max(camLift(camAt - (INTAKE_LOBE[c] as number)), camLift(camAt - (EXHAUST_LOBE[c] as number)));
    const last = recent[recent.length - 1];
    if (last !== undefined && FIRING_ORDER[(FIRING_ORDER.indexOf(last) + 1) % CYLINDERS] !== c + 1) orderFaults++;
    const compression = p >= 3 * Math.PI || p <= 1e-6;
    if (lift > 0 || !compression || Math.abs(wrapSigned(p - (CYCLE - sparkAdvance), CYCLE)) > 1e-6) sparkFaults++;
    recent = [...recent, c + 1].slice(-CYLINDERS);
    sparkCounts[c] = (sparkCounts[c] as number) + 1;
    sparkCount++;
    lastSparkCylinder = c + 1;
    lastSparkPhase = p;
    lastSparkLift = lift;
  };

  const reset = (): void => {
    crankSpeed = SPEED_DEFAULT;
    sparkAdvance = ADVANCE_DEFAULT;
    crank = 0;
    cam = 0;
    measuredCrankSpeed = SPEED_DEFAULT;
    measuredCamSpeed = SPEED_DEFAULT * (CRANK_TEETH / CAM_TEETH);
    sparkCounts.fill(0);
    recent = [];
    sparkCount = 0;
    lastSparkCylinder = 0;
    lastSparkPhase = 0;
    lastSparkLift = 0;
    timingFaults = 0;
    sparkFaults = 0;
    orderFaults = 0;
    update();
  };
  update();

  const ratioOk = (): boolean => crank < 0.01 * TAU || Math.abs(cam / crank - CRANK_TEETH / CAM_TEETH) < 1e-6;

  const model: InlineFourModel = {
    get crankSpeed() {
      return crankSpeed;
    },
    set crankSpeed(v: number) {
      crankSpeed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, v));
    },
    get sparkAdvance() {
      return sparkAdvance;
    },
    set sparkAdvance(v: number) {
      sparkAdvance = Math.min(ADVANCE_MAX, Math.max(0, v));
    },
    get crankTotal() {
      return crank;
    },
    get camTotal() {
      return cam;
    },
    sparkCounts,
    pinAngle: (c) => pin[c] as number,
    pistonDrop: (c) => drop[c] as number,
    intakeLift: (c) => intake[c] as number,
    exhaustLift: (c) => exhaust[c] as number,
    cyclePhase: (c) => phase[c] as number,
    stroke: (c) => STROKES[Math.min(3, Math.floor((phase[c] as number) / Math.PI))] as Stroke,
    contactAngle: (c) => wrap(contact(c), TAU),
    step(dt) {
      if (!(dt > 0)) return;
      const crankBefore = crank;
      const camBefore = cam;
      crank += crankSpeed * dt;
      // The sprocket pair: the cam turns by the crank's turn times the tooth ratio.
      cam += (crank - crankBefore) * (CRANK_TEETH / CAM_TEETH);
      measuredCrankSpeed = (crank - crankBefore) / dt;
      measuredCamSpeed = (cam - camBefore) / dt;
      update();
      for (let c = 0; c < CYLINDERS; c++) {
        if (!timingOk(intake[c] as number, phase[c] as number, INTAKE_OPENS, INTAKE_CLOSES)) timingFaults++;
        if (!timingOk(exhaust[c] as number, phase[c] as number, EXHAUST_OPENS, EXHAUST_CLOSES)) timingFaults++;
        // The rotor passes this cylinder's contact when the cam angle crosses it.
        const s = contact(c);
        const crossed = Math.floor((cam - s) / TAU);
        if (crossed > Math.floor((camBefore - s) / TAU)) {
          const camAt = s + crossed * TAU;
          const f = (camAt - camBefore) / (cam - camBefore);
          fire(c, camAt, crankBefore + f * (crank - crankBefore));
        }
      }
    },
    reset,
    get metrics(): Metrics {
      const turns = crank / TAU;
      return {
        crankAngle: wrap(crank, CYCLE),
        camAngle: wrap(cam, TAU),
        crankSpeed: measuredCrankSpeed,
        camSpeed: measuredCamSpeed,
        crankTurns: turns,
        camTurns: cam / TAU,
        camToCrankRatio: turns > 0 ? cam / crank : CRANK_TEETH / CAM_TEETH,
        cylinderPhase: Array.from(phase),
        strokeCylinder1: model.stroke(0),
        strokeCylinder2: model.stroke(1),
        strokeCylinder3: model.stroke(2),
        strokeCylinder4: model.stroke(3),
        pistonDrop: Array.from(drop),
        intakeValveLift: Array.from(intake),
        exhaustValveLift: Array.from(exhaust),
        sparkAdvance,
        sparkCount,
        sparkCounts: [...sparkCounts],
        firingOrder: [...recent],
        lastSparkCylinder,
        lastSparkPhase,
        lastSparkValveLift: lastSparkLift,
        timingFaults,
        sparkFaults,
        orderFaults,
      };
    },
    get criterion() {
      const ok = ratioOk() && timingFaults === 0 && sparkFaults === 0 && orderFaults === 0;
      return {
        met: ok,
        detail: `cam/crank ${(crank > 0 ? cam / crank : 0.5).toFixed(6)}, faults: valves ${timingFaults}, spark ${sparkFaults}, order ${orderFaults}, sparks ${sparkCount}`,
      };
    },
  };
  return model;
}
