import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

const TWO_PI = 2 * Math.PI;
/** Atmospheric pressure under the power piston, Pa. */
export const ATMOSPHERE = 101325;
/** Charge of working gas, as the mean absolute pressure of the cold engine, Pa. */
const CHARGE_PRESSURE = ATMOSPHERE;

/** The engine's fixed geometry, in metres. Heights count up from the lowest face of the power piston's crown. */
export const GEOMETRY = {
  boreRadius: 0.03,
  /** Crank radius of the power piston and of the displacer (both strokes are twice this). */
  crankRadius: 0.02,
  /** Connecting-rod length of both cranks. */
  rodLength: 0.07,
  /** Length of the displacer body. */
  displacerLength: 0.05,
  /** Lowest the displacer's underside ever sits above the piston's highest crown. */
  pistonGap: 0.005,
  /** Gap between the displacer's top and the hot cap at the displacer's highest. */
  capGap: 0.005,
  /** Dead volume of the regenerator and ducts, m³. */
  regeneratorVolume: 4e-5,
} as const;

const AREA = Math.PI * GEOMETRY.boreRadius ** 2;
const STROKE = 2 * GEOMETRY.crankRadius;
/** Height of the displacer's underside when it is lowest. */
export const DISPLACER_BASE = STROKE + GEOMETRY.pistonGap;
/** Height of the hot cap's inside face. */
export const CYLINDER_HEIGHT = DISPLACER_BASE + STROKE + GEOMETRY.displacerLength + GEOMETRY.capGap;

/** The displacer leads the power piston by this angle of crankshaft. */
export const DISPLACER_LEAD = Math.PI / 2;
export const COLD_TEMPERATURE = 300;
export const DEFAULTS = { hotTemperature: 700, loadTorque: 0.15 };
export const LIMITS = {
  hotTemperature: { min: 500, max: 900 },
  loadTorque: { min: 0, max: 0.25 },
} as const;

/** Flywheel inertia, kg·m². */
const INERTIA = 0.15;
/** Dry and viscous friction of the bearings: torque = FRICTION_DRY + FRICTION_VISCOUS · speed. */
const FRICTION_DRY = 0.02;
const FRICTION_VISCOUS = 0.03;
/** Below this speed the engine stalls, rad/s. */
const STALL_SPEED = 1.5;
/** Push of the flick, rad/s. */
const FLICK_SPEED = 20;
const SUBSTEPS = 4;
/** Points kept for one pressure-volume loop: one per 2° of crank, the first point and the closing point, with room to spare. */
const LOOP_POINTS = 190;
const SAMPLE_ANGLE = TWO_PI / 180;
/** The three samples of a peak fit must lie within this angle of crank, rad. */
const MAX_PEAK_SPAN = 0.5;
/** The flywheel never turns faster than this, rad/s. */
const MAX_SPEED = 90;
/** The most the measured lead may differ from 90°, rad (0.5°). */
const LEAD_TOLERANCE = (0.5 * Math.PI) / 180;
/** Largest relative gap between the start and end of a loop that still counts as closed. */
const CLOSURE_TOLERANCE = 1e-6;

/** Height above the lowest position of a slider-crank slider at crank angle `phi`, 0 at phi = 0 and 2r at phi = π. */
export function sliderHeight(phi: number): number {
  const { crankRadius: r, rodLength: l } = GEOMETRY;
  const s = r * Math.sin(phi);
  return r * (1 - Math.cos(phi)) - (l - Math.sqrt(l * l - s * s));
}

/** d(sliderHeight)/d(phi), metres per radian. */
function sliderSpeed(phi: number): number {
  const { crankRadius: r, rodLength: l } = GEOMETRY;
  const sin = Math.sin(phi);
  return r * sin + (r * r * sin * Math.cos(phi)) / Math.sqrt(l * l - r * r * sin * sin);
}

/** Height of the power piston's crown at crank angle `theta`. */
export const pistonHeight = (theta: number): number => sliderHeight(theta);
/** Height of the displacer's underside at crank angle `theta`: its crank leads the piston's by 90°. */
export const displacerHeight = (theta: number): number => DISPLACER_BASE + sliderHeight(theta + DISPLACER_LEAD);

/** Fits a parabola through three (angle, height) samples and returns the angle of its vertex. */
function vertex(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number): number {
  const d01 = (y1 - y0) / (x1 - x0);
  const d12 = (y2 - y1) / (x2 - x1);
  const curvature = (d12 - d01) / (x2 - x0);
  return curvature === 0 ? x1 : (x0 + x1) / 2 - d01 / (2 * curvature);
}

/** Tracks the crank angle at which a height passes its maximum, from samples taken as the crank turns. */
class PeakFinder {
  private x0 = Number.NaN;
  private y0 = Number.NaN;
  private x1 = Number.NaN;
  private y1 = Number.NaN;
  /** Angle of the latest maximum, or NaN. */
  peak = Number.NaN;

  push(x: number, y: number): boolean {
    let found = false;
    if (this.y0 < this.y1 && this.y1 >= y && x - this.x0 < MAX_PEAK_SPAN) {
      this.peak = vertex(this.x0, this.y0, this.x1, this.y1, x, y);
      found = true;
    }
    this.x0 = this.x1;
    this.y0 = this.y1;
    this.x1 = x;
    this.y1 = y;
    return found;
  }

  clear(): void {
    this.x0 = this.y0 = this.x1 = this.y1 = this.peak = Number.NaN;
  }
}

export interface StirlingModel extends ExhibitModel {
  /** Temperature of the hot end, K. */
  hotTemperature: number;
  /** Torque the load takes from the shaft, N·m. */
  loadTorque: number;
  /** Spins the flywheel by hand. */
  flick(): void;
  /** Crank angle of the power piston, rad, counted from its lowest position and kept in [0, 2π). */
  readonly crankAngle: number;
  readonly speed: number;
  readonly cycles: number;
  readonly running: boolean;
  /** Volume above the power piston, m³, and the pressure now, Pa. */
  readonly volume: number;
  readonly pressure: number;
  /** Gas volumes of the hot and cold spaces, m³. */
  readonly hotVolume: number;
  readonly coldVolume: number;
  /** The loop being drawn this turn, and the last whole loop: volume (m³) and pressure (Pa) per sample. */
  readonly currentLoop: { readonly volume: Float64Array; readonly pressure: Float64Array; readonly length: number };
  readonly lastLoop: { readonly volume: Float64Array; readonly pressure: Float64Array; readonly length: number };
  /** Incremented when either loop changes. */
  readonly loopVersion: number;
  /** Lowest and highest pressure of a turn at the present temperatures, Pa. */
  readonly pressureRange: { readonly min: number; readonly max: number };
  /** Lowest and highest volume of a turn, m³. */
  readonly volumeRange: { readonly min: number; readonly max: number };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

interface Loop {
  volume: Float64Array;
  pressure: Float64Array;
  length: number;
}

const newLoop = (): Loop => ({ volume: new Float64Array(LOOP_POINTS), pressure: new Float64Array(LOOP_POINTS), length: 0 });

/**
 * A beta Stirling engine: the displacer and the power piston share one cylinder, and both run from one crankshaft whose
 * displacer crank leads the piston's by 90°. The gas is isothermal in a hot space (above the displacer), a cold space (below
 * it) and the regenerator; its pressure follows from the volumes the two slider-cranks give. The pressure pushes the piston,
 * so the flywheel turns against friction and a load. (The displacer is pressure-balanced, so it takes no work.)
 */
export function createModel(rng: RngStream): StirlingModel {
  const kickSpeed = (): number => rng.range(14, 18);
  let phase = 0;
  let omega = 0;
  let cycles = 0;
  let hot: number = DEFAULTS.hotTemperature;
  let load: number = DEFAULTS.loadTorque;
  let regenerator = 0;
  let pressureRange = { min: 0, max: 0 };
  // Gas state at `phase`.
  let hotVolume = 0;
  let coldVolume = 0;
  let volume = 0;
  let pressure = 0;
  let gasMass = 0;
  let current = newLoop();
  let last = newLoop();
  let version = 0;
  let lastSamplePhase = 0;
  const peaks = { displacer: new PeakFinder(), piston: new PeakFinder() };
  let lead = 0;
  let leadMeasured = false;
  let loopWork = 0;
  let loopClosure = 1;
  let loopMin = 0;
  let loopMax = 0;

  /** Mean temperature of the regenerator: logarithmic between hot and cold. */
  const regeneratorTemperature = (): number => (hot - COLD_TEMPERATURE) / Math.log(hot / COLD_TEMPERATURE);

  /** Sets the gas state for the crank at `theta`. */
  const evaluate = (theta: number): void => {
    const top = pistonHeight(theta);
    const under = displacerHeight(theta);
    hotVolume = AREA * (CYLINDER_HEIGHT - under - GEOMETRY.displacerLength);
    coldVolume = AREA * (under - top);
    volume = hotVolume + coldVolume + GEOMETRY.regeneratorVolume;
    pressure = gasMass / (hotVolume / hot + GEOMETRY.regeneratorVolume / regenerator + coldVolume / COLD_TEMPERATURE);
  };

  const refreshTemperatures = (): void => {
    regenerator = regeneratorTemperature();
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < 72; k++) {
      evaluate((k * TWO_PI) / 72);
      lo = Math.min(lo, pressure);
      hi = Math.max(hi, pressure);
    }
    pressureRange = { min: lo, max: hi };
    evaluate(phase);
  };

  const charge = (): void => {
    hot = DEFAULTS.hotTemperature;
    regenerator = regeneratorTemperature();
    gasMass = 1;
    evaluate(0);
    // m·R such that the engine holds CHARGE_PRESSURE at the start of the turn.
    gasMass = CHARGE_PRESSURE / pressure;
  };

  const volumeRange = ((): { min: number; max: number } => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < 72; k++) {
      const theta = (k * TWO_PI) / 72;
      const v = AREA * (CYLINDER_HEIGHT - GEOMETRY.displacerLength - pistonHeight(theta)) + GEOMETRY.regeneratorVolume;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    return { min: lo, max: hi };
  })();

  const sample = (): void => {
    if (current.length >= LOOP_POINTS) return;
    current.volume[current.length] = volume;
    current.pressure[current.length] = pressure;
    current.length++;
    lastSamplePhase = phase;
    version++;
  };

  /** Closes the loop that has just been drawn: its area, its closure and its pressure extremes. */
  const finishLoop = (): void => {
    const { volume: v, pressure: p, length: n } = current;
    let work = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < n; i++) {
      const pi = p[i] as number;
      lo = Math.min(lo, pi);
      hi = Math.max(hi, pi);
      if (i > 0) work += 0.5 * (pi + (p[i - 1] as number)) * ((v[i] as number) - (v[i - 1] as number));
    }
    const dp = Math.abs((p[n - 1] as number) - (p[0] as number)) / (p[0] as number);
    const dv = Math.abs((v[n - 1] as number) - (v[0] as number)) / (v[0] as number);
    loopWork = work;
    loopClosure = Math.max(dp, dv);
    loopMin = lo;
    loopMax = hi;
    const done = last;
    last = current;
    current = done;
    current.length = 0;
    cycles++;
  };

  const start = (): void => {
    phase = 0;
    omega = kickSpeed();
    cycles = 0;
    hot = DEFAULTS.hotTemperature;
    load = DEFAULTS.loadTorque;
    current.length = 0;
    last.length = 0;
    peaks.displacer.clear();
    peaks.piston.clear();
    lead = 0;
    leadMeasured = false;
    loopWork = 0;
    loopClosure = 1;
    loopMin = 0;
    loopMax = 0;
    refreshTemperatures();
    sample();
  };

  const m: StirlingModel = {
    get hotTemperature() {
      return hot;
    },
    set hotTemperature(v: number) {
      hot = clamp(v, LIMITS.hotTemperature.min, LIMITS.hotTemperature.max);
      refreshTemperatures();
    },
    get loadTorque() {
      return load;
    },
    set loadTorque(v: number) {
      load = clamp(v, LIMITS.loadTorque.min, LIMITS.loadTorque.max);
    },
    flick() {
      omega = Math.min(MAX_SPEED, omega + FLICK_SPEED);
    },
    get crankAngle() {
      return phase;
    },
    get speed() {
      return omega;
    },
    get cycles() {
      return cycles;
    },
    get running() {
      return omega > 0;
    },
    get volume() {
      return volume;
    },
    get pressure() {
      return pressure;
    },
    get hotVolume() {
      return hotVolume;
    },
    get coldVolume() {
      return coldVolume;
    },
    get currentLoop() {
      return current;
    },
    get lastLoop() {
      return last;
    },
    get loopVersion() {
      return version;
    },
    get pressureRange() {
      return pressureRange;
    },
    get volumeRange() {
      return volumeRange;
    },
    step(dt) {
      let remaining = dt;
      const slice = dt / SUBSTEPS;
      while (remaining > 1e-12 && omega > 0) {
        let h = Math.min(remaining, slice);
        let dTheta = omega * h;
        const wraps = phase + dTheta >= TWO_PI;
        if (wraps) {
          dTheta = TWO_PI - phase;
          h = dTheta / omega;
        }
        // The gas pushes the piston down and the crank round: torque = -(p - p_atm) · A · dh/dθ.
        const gasTorque = -(pressure - ATMOSPHERE) * AREA * sliderSpeed(phase);
        const resistance = FRICTION_DRY + FRICTION_VISCOUS * omega + load;
        const next = omega + ((gasTorque - resistance) / INERTIA) * h;
        const before = cycles * TWO_PI + phase;
        phase = wraps ? TWO_PI : phase + dTheta;
        omega = next < STALL_SPEED ? 0 : Math.min(next, MAX_SPEED);
        evaluate(phase);
        const angle = before + dTheta;
        peaks.displacer.push(angle, displacerHeight(angle));
        if (peaks.piston.push(angle, pistonHeight(angle)) && !Number.isNaN(peaks.displacer.peak)) {
          lead = (((peaks.piston.peak - peaks.displacer.peak) % TWO_PI) + TWO_PI) % TWO_PI;
          leadMeasured = true;
        }
        if (wraps) {
          sample();
          finishLoop();
          phase = 0;
          evaluate(0);
          sample();
        } else if (phase - lastSamplePhase >= SAMPLE_ANGLE && current.length < LOOP_POINTS - 1) {
          sample();
        }
        remaining -= h;
      }
    },
    reset() {
      start();
    },
    get metrics(): Metrics {
      return {
        crankAngle: phase,
        displacerCrankAngle: (phase + DISPLACER_LEAD) % TWO_PI,
        shaftSpeed: omega,
        cycles,
        hotTemperature: hot,
        coldTemperature: COLD_TEMPERATURE,
        loadTorque: load,
        pressure,
        volume,
        hotVolume,
        coldVolume,
        displacerLead: lead,
        loopWork,
        loopClosure,
        maxPressure: loopMax,
        minPressure: loopMin,
        indicatedPower: (loopWork * omega) / TWO_PI,
        running: omega > 0,
      };
    },
    get criterion() {
      const leadOk = leadMeasured && Math.abs(lead - DISPLACER_LEAD) <= LEAD_TOLERANCE;
      const loopOk = cycles > 0 && loopClosure <= CLOSURE_TOLERANCE && loopWork > 0;
      const degrees = (lead * 180) / Math.PI;
      return {
        met: leadOk && loopOk,
        detail: `lead ${degrees.toFixed(3)}°, loop work ${loopWork.toFixed(4)} J, closure ${loopClosure.toExponential(2)}, ${cycles} cycles`,
      };
    },
  };

  charge();
  start();
  return m;
}
