import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

const GRAVITY = 9.80665;
/** Strokes per second of the pump handle. */
const PUMP_HZ = 0.8;
/** Travel of the small piston in one downstroke, in metres. */
export const STROKE = 0.12;
/** The platen's highest height above its rest position, in metres. */
export const RAM_TRAVEL = 0.25;
/** How fast the release valve lets the platen sink, in m/s. */
const RELEASE_SPEED = 0.12;
const REL_TOLERANCE = 1e-9;

export const DEFAULTS = { smallRadius: 0.02, largeRadius: 0.06, inputForce: 200, loadMass: 100 };
export const LIMITS = {
  smallRadius: { min: 0.01, max: 0.03 },
  largeRadius: { min: 0.04, max: 0.09 },
  inputForce: { min: 50, max: 500 },
  loadMass: { min: 0, max: 2000 },
} as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const area = (r: number): number => Math.PI * r * r;

/** A Bramah press: a small pumping piston and a large lifting piston joined by incompressible fluid. */
export interface PressModel extends ExhibitModel {
  /** Radii of the two pistons, m. Setting one starts a fresh travel measurement. */
  smallRadius: number;
  largeRadius: number;
  inputForce: number;
  loadMass: number;
  pumping: boolean;
  /** Opens the release valve: the platen sinks to its rest position. */
  release(): void;
  /** Depth of the small piston below the top of its stroke, m. */
  readonly smallDepth: number;
  /** Height of the platen above rest, m. */
  readonly platenHeight: number;
  readonly releasing: boolean;
  /** Downstrokes finished since the start. */
  readonly strokes: number;
  readonly canLift: boolean;
}

export function createModel(rng: RngStream): PressModel {
  const phase0 = (): number => rng.range(0, 0.5);
  let phase = phase0();
  let platen = 0;
  let strokes = 0;
  let releasing = false;
  const radii = { small: DEFAULTS.smallRadius, large: DEFAULTS.largeRadius };
  // Travel of both pistons while pumping, since the areas were last set.
  let travelIn = 0;
  let travelOut = 0;

  const smallArea = (): number => area(m.smallRadius);
  const largeArea = (): number => area(m.largeRadius);
  const depthAt = (p: number): number => (STROKE / 2) * (1 - Math.cos(p));
  const outputForce = (): number => (m.inputForce / smallArea()) * largeArea();
  const canLift = (): boolean => outputForce() >= m.loadMass * GRAVITY;
  const resetTravel = (): void => {
    travelIn = 0;
    travelOut = 0;
  };

  const m: PressModel = {
    get smallRadius() {
      return radii.small;
    },
    set smallRadius(v: number) {
      radii.small = clamp(v, LIMITS.smallRadius.min, LIMITS.smallRadius.max);
      resetTravel();
    },
    get largeRadius() {
      return radii.large;
    },
    set largeRadius(v: number) {
      radii.large = clamp(v, LIMITS.largeRadius.min, LIMITS.largeRadius.max);
      resetTravel();
    },
    inputForce: DEFAULTS.inputForce,
    loadMass: DEFAULTS.loadMass,
    pumping: true,
    release() {
      if (platen > 0) releasing = true;
    },
    get smallDepth() {
      return depthAt(phase);
    },
    get platenHeight() {
      return platen;
    },
    get releasing() {
      return releasing;
    },
    get strokes() {
      return strokes;
    },
    get canLift() {
      return canLift();
    },
    step(dt) {
      if (releasing) {
        platen = Math.max(0, platen - RELEASE_SPEED * dt);
        if (platen === 0) releasing = false;
        return;
      }
      if (!m.pumping) return;
      const twoPi = 2 * Math.PI;
      const next = phase + twoPi * PUMP_HZ * dt;
      const down = Math.sin((phase + next) / 2) > 0;
      if (down) {
        // The loaded platen holds the handle: the pump cannot push fluid against more than it can lift.
        if (!canLift()) return;
        const swept = depthAt(next) - depthAt(phase);
        // Incompressible fluid: the volume the small piston displaces raises the large one, up to its stop.
        const dOut = Math.min((swept * smallArea()) / largeArea(), RAM_TRAVEL - platen);
        const dIn = (dOut * largeArea()) / smallArea();
        platen += dOut;
        travelIn += dIn;
        travelOut += dOut;
      }
      if (phase < Math.PI && next >= Math.PI) strokes += 1;
      phase = next % twoPi;
      if (platen >= RAM_TRAVEL) releasing = true;
    },
    reset() {
      phase = phase0();
      platen = 0;
      strokes = 0;
      releasing = false;
      radii.small = DEFAULTS.smallRadius;
      radii.large = DEFAULTS.largeRadius;
      m.inputForce = DEFAULTS.inputForce;
      m.loadMass = DEFAULTS.loadMass;
      m.pumping = true;
      resetTravel();
    },
    get metrics(): Metrics {
      const aS = smallArea();
      const aL = largeArea();
      const fOut = outputForce();
      return {
        smallArea: aS,
        largeArea: aL,
        areaRatio: aL / aS,
        inputForce: m.inputForce,
        outputForce: fOut,
        forceRatio: fOut / m.inputForce,
        pressure: m.inputForce / aS,
        loadMass: m.loadMass,
        inputTravel: travelIn,
        outputTravel: travelOut,
        displacementRatio: travelOut > 0 ? travelIn / travelOut : 0,
        platenHeight: platen,
        strokes,
        lifting: canLift(),
      };
    },
    get criterion() {
      const ratio = largeArea() / smallArea();
      const forceRatio = outputForce() / m.inputForce;
      const forceOk = Math.abs(forceRatio - ratio) <= REL_TOLERANCE * ratio;
      const dispRatio = travelOut > 0 ? travelIn / travelOut : ratio;
      const dispOk = Math.abs(dispRatio - ratio) <= 1e-6 * ratio;
      return { met: forceOk && dispOk, detail: `force ${forceRatio.toFixed(4)}x, travel ${dispRatio.toFixed(4)}x, area ${ratio.toFixed(4)}x` };
    },
  };

  return m;
}
