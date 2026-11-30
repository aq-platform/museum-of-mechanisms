import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

/** Pitch radius of the flex spline before it is deformed, in metres. */
export const FLEX_RADIUS = 0.3;
/** Teeth the circular spline has over the flex spline: two, because the wave generator has two lobes. */
export const TOOTH_DIFFERENCE = 2;
export const FLEX_TEETH_MIN = 40;
export const FLEX_TEETH_MAX = 100;
export const FLEX_TEETH_DEFAULT = 50;
export const INPUT_SPEED_MIN = 1;
export const INPUT_SPEED_MAX = 24;
export const INPUT_SPEED_DEFAULT = 6;
/** The criterion asks for a visible deformation: at least this much radial deflection, in metres. */
export const MIN_DEFLECTION = 0.002;
/** The criterion's tolerance on the reduction, as a fraction. */
export const REDUCTION_TOLERANCE = 0.005;
/** A flex tooth counts as engaged when its pitch line reaches within this fraction of a module of the circular spline's. */
const ENGAGE_DEPTH = 0.35;
const SAMPLES = 360;

export type FixedMember = "circular" | "flex";
export const FIXED_MEMBERS: readonly FixedMember[] = ["circular", "flex"];

/** The tooth module, in metres, of a flex spline with `flexTeeth` teeth on the standard pitch radius. */
export function moduleOf(flexTeeth: number): number {
  return (2 * FLEX_RADIUS) / flexTeeth;
}

/** Pitch radius of the circular spline, whose teeth number `flexTeeth + TOOTH_DIFFERENCE`. */
export function circularRadius(flexTeeth: number): number {
  return (moduleOf(flexTeeth) * (flexTeeth + TOOTH_DIFFERENCE)) / 2;
}

/**
 * How far the wave generator pushes the flex spline out along its major axis: the gap between the two pitch radii,
 * because the flex teeth must reach the circular spline's teeth there.
 */
export function deflectionOf(flexTeeth: number): number {
  return circularRadius(flexTeeth) - FLEX_RADIUS;
}

/** Half the angle, from the wave generator's major axis, over which the flex teeth are in mesh with the circular spline. */
export function engagedHalfAngle(flexTeeth: number): number {
  const reach = circularRadius(flexTeeth) - ENGAGE_DEPTH * moduleOf(flexTeeth);
  const c = (reach - FLEX_RADIUS) / deflectionOf(flexTeeth);
  return Math.acos(Math.min(1, Math.max(-1, c))) / 2;
}

/** A point on the flex spline's pitch line with the unit normal pointing away from the axis. */
export interface PitchPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/**
 * Where the material of the flex spline lying at angle `alpha` when it is round ends up when the wave generator's major
 * axis points along `theta`. The ring cannot stretch, so a point that moves out by `w0 cos 2psi` also slides along the
 * ring by `-(w0 / 2 rf) sin 2psi`, where psi is the angle from the major axis.
 */
export function pitchPoint(w0: number, alpha: number, theta: number, out: PitchPoint): void {
  const psi = alpha - theta;
  const c = Math.cos(2 * psi);
  const s = Math.sin(2 * psi);
  const radius = FLEX_RADIUS + w0 * c;
  const angle = alpha - (w0 / (2 * FLEX_RADIUS)) * s;
  const dRadius = -2 * w0 * s;
  const dAngle = 1 - (w0 / FLEX_RADIUS) * c;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  out.x = radius * ca;
  out.y = radius * sa;
  const tx = dRadius * ca - radius * sa * dAngle;
  const ty = dRadius * sa + radius * ca * dAngle;
  const length = Math.hypot(tx, ty);
  out.nx = ty / length;
  out.ny = -tx / length;
}

/** The wave generator, flex spline and circular spline of a strain-wave gear. */
export interface StrainWaveModel extends ExhibitModel {
  /** Flex spline teeth; the circular spline has two more. Setting it restarts the gear. */
  flexTeeth: number;
  /** Which member is held still; the other turns as the output. Setting it restarts the gear. */
  fixed: FixedMember;
  inputSpeed: number;
  readonly circularTeeth: number;
  readonly deflection: number;
  /** Angles of the wave generator's major axis, the flex spline and the circular spline, in radians. */
  readonly inputAngle: number;
  readonly flexAngle: number;
  readonly circularAngle: number;
  readonly outputAngle: number;
  /** Teeth the output member has turned through, counted from the start. */
  readonly outputTeeth: number;
  /** Flex teeth whose pitch line is in mesh with the circular spline. */
  engagedTeeth(): number;
}

export function createModel(_rng: RngStream): StrainWaveModel {
  let flexTeeth = FLEX_TEETH_DEFAULT;
  let fixed: FixedMember = "circular";
  let theta = 0;
  let flexAngle = 0;
  let circularAngle = 0;
  let outputRate = 0;
  let inputSpeed = INPUT_SPEED_DEFAULT;

  const circularTeeth = (): number => flexTeeth + TOOTH_DIFFERENCE;
  const outputAngle = (): number => (fixed === "circular" ? flexAngle : circularAngle);
  const outputMemberTeeth = (): number => (fixed === "circular" ? flexTeeth : circularTeeth());
  const nominalReduction = (): number => outputMemberTeeth() / TOOTH_DIFFERENCE;
  const restart = (): void => {
    theta = 0;
    flexAngle = 0;
    circularAngle = 0;
    outputRate = 0;
  };

  /** Largest radial deflection of the pitch line, found by walking round it. */
  const measuredDeflection = (): number => {
    const w0 = deflectionOf(flexTeeth);
    const p: PitchPoint = { x: 0, y: 0, nx: 0, ny: 0 };
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < SAMPLES; i++) {
      pitchPoint(w0, (i / SAMPLES) * 2 * Math.PI, 0, p);
      const r = Math.hypot(p.x, p.y);
      lo = Math.min(lo, r);
      hi = Math.max(hi, r);
    }
    return (hi - lo) / 2;
  };

  const engaged = (): number => {
    const w0 = deflectionOf(flexTeeth);
    const reach = circularRadius(flexTeeth) - ENGAGE_DEPTH * moduleOf(flexTeeth);
    let count = 0;
    for (let i = 0; i < flexTeeth; i++) {
      const psi = flexAngle + (2 * Math.PI * i) / flexTeeth - theta;
      if (FLEX_RADIUS + w0 * Math.cos(2 * psi) >= reach) count++;
    }
    return count;
  };

  const measuredReduction = (): number => (Math.abs(outputAngle()) > 1e-6 && Math.abs(theta) > 1 ? Math.abs(theta / outputAngle()) : nominalReduction());

  const m: StrainWaveModel = {
    get flexTeeth() {
      return flexTeeth;
    },
    set flexTeeth(n: number) {
      const even = 2 * Math.round(n / 2);
      flexTeeth = Math.min(FLEX_TEETH_MAX, Math.max(FLEX_TEETH_MIN, even));
      restart();
    },
    get fixed() {
      return fixed;
    },
    set fixed(f: FixedMember) {
      fixed = f;
      restart();
    },
    get inputSpeed() {
      return inputSpeed;
    },
    set inputSpeed(v: number) {
      inputSpeed = Math.min(INPUT_SPEED_MAX, Math.max(INPUT_SPEED_MIN, v));
    },
    get circularTeeth() {
      return circularTeeth();
    },
    get deflection() {
      return deflectionOf(flexTeeth);
    },
    get inputAngle() {
      return theta;
    },
    get flexAngle() {
      return flexAngle;
    },
    get circularAngle() {
      return circularAngle;
    },
    get outputAngle() {
      return outputAngle();
    },
    get outputTeeth() {
      return (outputAngle() / (2 * Math.PI)) * outputMemberTeeth();
    },
    engagedTeeth: engaged,
    step(dt) {
      const before = outputAngle();
      theta += inputSpeed * dt;
      // The wave generator drags the teeth round: each turn of it moves the free member by the tooth difference.
      // Fixed circular spline: the flex spline falls back by (Nc - Nf) / Nf of the turn. Fixed flex spline: the
      // circular spline is carried forward by (Nc - Nf) / Nc of it.
      if (fixed === "circular") flexAngle = theta * (1 - circularTeeth() / flexTeeth);
      else circularAngle = theta * (1 - flexTeeth / circularTeeth());
      outputRate = (outputAngle() - before) / dt;
    },
    reset() {
      flexTeeth = FLEX_TEETH_DEFAULT;
      fixed = "circular";
      inputSpeed = INPUT_SPEED_DEFAULT;
      restart();
    },
    get metrics(): Metrics {
      const reduction = measuredReduction();
      return {
        flexTeeth,
        circularTeeth: circularTeeth(),
        toothDifference: TOOTH_DIFFERENCE,
        module: moduleOf(flexTeeth),
        flexRadius: FLEX_RADIUS,
        circularRadius: circularRadius(flexTeeth),
        flexDeflection: measuredDeflection(),
        engagedTeeth: engaged(),
        fixedCircular: fixed === "circular",
        inputAngle: theta,
        outputAngle: outputAngle(),
        inputSpeed,
        outputSpeed: outputRate,
        outputReversed: outputRate < 0,
        reduction,
        nominalReduction: nominalReduction(),
        reductionError: Math.abs(reduction - nominalReduction()) / nominalReduction(),
        outputTeeth: m.outputTeeth,
      };
    },
    get criterion() {
      const deflection = measuredDeflection();
      const reduction = measuredReduction();
      const error = Math.abs(reduction - nominalReduction()) / nominalReduction();
      const reversed = fixed === "circular";
      const directionOk = Math.abs(theta) < 1e-6 || (outputRate < 0) === reversed;
      const met = deflection >= MIN_DEFLECTION && error <= REDUCTION_TOLERANCE && directionOk && engaged() >= 2;
      return {
        met,
        detail: `${flexTeeth} flex teeth, tooth difference ${TOOTH_DIFFERENCE}: reduction ${reduction.toFixed(3)} vs ${nominalReduction().toFixed(3)}, deflection ${(deflection * 1000).toFixed(2)} mm`,
      };
    },
  };
  return m;
}
