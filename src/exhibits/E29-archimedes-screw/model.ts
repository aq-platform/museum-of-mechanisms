/**
 * Archimedes screw (E29). A hand crank turns the screw through a 2:1 pair of gears. The flight cuts the trough into
 * pockets; each turn the foot of the screw scoops one pocket of water out of the lower tank, the pocket climbs one
 * pitch for every turn, and its water spills into the upper tank. A return pipe brings the water back down.
 *
 * Everything follows from the rotation angle: how many pockets have been scooped, where each one is and when it
 * spills. The flow rate is measured, as the water that really spilled over a trailing window, never computed from
 * the rotation speed.
 */
import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";
import {
  CRANK,
  DRAIN_SECONDS,
  GEAR_RATIO,
  IMMERSION,
  LOWER_TANK,
  PIPE_SECONDS,
  POCKET_VOLUME,
  SCREW,
  TILT,
  WATER,
  fillFraction,
  layoutFor,
  pipePoint,
  troughPoint,
} from "./geometry";
import type { Layout } from "./geometry";
import { ParticleWater } from "./water";
import type { Basin } from "./water";

/** The flow is measured over this many seconds, in bins of BIN_SECONDS. */
const WINDOW_BINS = 32;
const BIN_SECONDS = 0.5;
/** A pocket's water spreads over this fraction of a pitch. */
const POCKET_SPREAD = 0.55;
/** Distance over which a scooped particle glides from where it lay to its place in the pocket. */
const GLIDE = 0.15;
/** The measured water per turn may differ from one full pocket's by this fraction and the criterion still holds. */
const TOLERANCE = 0.25;

const NOT_CARRIED = 0;
const IN_SCREW = 1;
const IN_PIPE = 2;

export interface ScrewModel extends ExhibitModel {
  /** Crank speed in rad/s. The screw turns GEAR_RATIO times faster. */
  crankSpeed: number;
  /** Tilt of the screw's axis above the horizontal, in radians. */
  tilt: number;
  /** How much of the foot of the screw is under water, 0-1. */
  immersion: number;
  readonly water: ParticleWater;
  readonly lowerTank: Basin;
  readonly upperTank: Basin;
  readonly layout: Layout;
  /** Rotation angle of the screw in radians. */
  readonly angle: number;
  /** Turns of the screw so far. */
  readonly turns: number;
  /** Rotation angle of the crank in radians (opposite direction to the screw). */
  readonly crankAngle: number;
  /** Writes the places of the particles carried by the screw and the pipe into `water.x/y/z`. Call before drawing. */
  placeCarried(): void;
}

export function createModel(rng: RngStream): ScrewModel {
  // The stream is drawn in the same order here and in reset(): the start angle first, then the water's settling.
  const startPhi = rng.next();
  const water = new ParticleWater(WATER.count, WATER.unitVolume, rng);
  const lowerTank = water.addBasin(LOWER_TANK.x0, LOWER_TANK.x1, LOWER_TANK.z0, LOWER_TANK.z1, LOWER_TANK.floorY);
  const initialLayout = layoutFor(TILT.initial, IMMERSION.initial);
  const u0 = initialLayout.upper;
  const upperTank = water.addBasin(u0.x0, u0.x1, u0.z0, u0.z1, u0.floorY);

  const kind = new Uint8Array(WATER.count);
  const phi0 = new Float64Array(WATER.count);
  const offset = new Float64Array(WATER.count);
  const exitPhi = new Float64Array(WATER.count);
  const pipeFraction = new Float64Array(WATER.count);
  const pickX = new Float64Array(WATER.count);
  const pickY = new Float64Array(WATER.count);
  const pickZ = new Float64Array(WATER.count);
  const carried = new Int32Array(WATER.count);
  let carriedCount = 0;

  let crank: number = CRANK.initial;
  let tilt: number = TILT.initial;
  let immersion: number = IMMERSION.initial;
  let layout = initialLayout;

  let phi = startPhi;
  let nextScoop = Math.ceil(phi);
  let drainDebt = 0;
  let deliveredParticles = 0;
  let scoopedParticles = 0;
  let clock = 0;

  const binDelivered = new Float64Array(WINDOW_BINS);
  const binTurns = new Float64Array(WINDOW_BINS);
  let head = 0;
  let binTime = 0;
  let filledBins = 0;

  /** Golden-ratio sequences give each particle a fixed, evenly spread place in its pocket without drawing randomness. */
  const spreadA = (i: number): number => (i * 0.6180339887498949) % 1;
  const spreadB = (i: number): number => (i * 0.7548776662466927) % 1;

  const capacity = (): number => Math.max(1, Math.round((POCKET_VOLUME * fillFraction(tilt, immersion)) / WATER.unitVolume));

  const carry = (i: number, how: number): void => {
    kind[i] = how;
    carried[carriedCount++] = i;
  };

  const scoop = (turn: number): void => {
    const n = capacity();
    for (let j = 0; j < n; j++) {
      const i = water.take(lowerTank, layout.pivot.x, 0);
      if (i < 0) return;
      phi0[i] = turn;
      offset[i] = POCKET_SPREAD * SCREW.pitch * ((j + 0.5) / n);
      exitPhi[i] = turn + (SCREW.length - (offset[i] as number)) / SCREW.pitch;
      pickX[i] = water.x[i] as number;
      pickY[i] = water.y[i] as number;
      pickZ[i] = water.z[i] as number;
      carry(i, IN_SCREW);
      scoopedParticles++;
    }
  };

  /** The water spills over the lip at the top of the trough. */
  const spill = (i: number): void => {
    const lip = troughPoint(layout, SCREW.length, 0.085);
    water.x[i] = lip.x;
    water.y[i] = lip.y;
    water.z[i] = (spreadB(i) - 0.5) * 0.08;
    water.release(i, 0.3, 0, 0);
    deliveredParticles++;
  };

  const outOfPipe = (i: number): void => {
    const end = layout.pipe[2];
    water.x[i] = end.x;
    water.y[i] = end.y;
    water.z[i] = end.z;
    water.release(i, 0, 0, 0);
  };

  const placeUpperTank = (): void => {
    const u = layout.upper;
    water.moveBasin(upperTank, u.x0 - upperTank.x0, u.floorY - upperTank.floorY);
  };

  const setLayout = (): void => {
    layout = layoutFor(tilt, immersion);
    placeUpperTank();
  };

  const clearWindow = (): void => {
    binDelivered.fill(0);
    binTurns.fill(0);
    head = 0;
    binTime = 0;
    filledBins = 0;
  };

  const windowSeconds = (): number => filledBins * BIN_SECONDS + binTime;
  const sum = (a: Float64Array): number => {
    let s = 0;
    for (let k = 0; k < WINDOW_BINS; k++) s += a[k] as number;
    return s;
  };
  const flowPerTurn = (): number => {
    const turns = sum(binTurns);
    return turns > 0.05 ? (sum(binDelivered) * WATER.unitVolume) / turns : 0;
  };

  const model: ScrewModel = {
    get crankSpeed() {
      return crank;
    },
    set crankSpeed(v: number) {
      crank = Math.min(CRANK.max, Math.max(CRANK.min, v));
    },
    get tilt() {
      return tilt;
    },
    set tilt(v: number) {
      tilt = Math.min(TILT.max, Math.max(TILT.min, v));
      setLayout();
    },
    get immersion() {
      return immersion;
    },
    set immersion(v: number) {
      immersion = Math.min(IMMERSION.max, Math.max(IMMERSION.min, v));
      setLayout();
    },
    water,
    lowerTank,
    upperTank,
    get layout() {
      return layout;
    },
    get angle() {
      return phi * 2 * Math.PI;
    },
    get turns() {
      return phi;
    },
    get crankAngle() {
      return -(phi * 2 * Math.PI) / GEAR_RATIO;
    },

    step(dt) {
      const dPhi = (crank * GEAR_RATIO * dt) / (2 * Math.PI);
      phi += dPhi;
      clock += dt;
      while (phi >= nextScoop) scoop(nextScoop++);

      const before = deliveredParticles;
      for (let k = 0; k < carriedCount; ) {
        const i = carried[k] as number;
        let done = false;
        if (kind[i] === IN_SCREW) {
          if (phi >= (exitPhi[i] as number)) {
            spill(i);
            done = true;
          }
        } else {
          pipeFraction[i] = (pipeFraction[i] as number) + dt / PIPE_SECONDS;
          if ((pipeFraction[i] as number) >= 1) {
            outOfPipe(i);
            done = true;
          }
        }
        if (done) {
          kind[i] = NOT_CARRIED;
          carried[k] = carried[--carriedCount] as number;
        } else k++;
      }

      // The upper tank drains into the return pipe as a linear reservoir.
      drainDebt += (upperTank.count / DRAIN_SECONDS) * dt;
      while (drainDebt >= 1) {
        const i = water.take(upperTank, layout.pipe[0].x, 0);
        if (i < 0) {
          drainDebt = 0;
          break;
        }
        drainDebt -= 1;
        pipeFraction[i] = 0;
        carry(i, IN_PIPE);
      }
      water.step(dt);

      binDelivered[head] = (binDelivered[head] as number) + (deliveredParticles - before);
      binTurns[head] = (binTurns[head] as number) + dPhi;
      binTime += dt;
      if (binTime >= BIN_SECONDS) {
        binTime -= BIN_SECONDS;
        head = (head + 1) % WINDOW_BINS;
        binDelivered[head] = 0;
        binTurns[head] = 0;
        filledBins = Math.min(filledBins + 1, WINDOW_BINS - 1);
      }
    },

    placeCarried() {
      for (let k = 0; k < carriedCount; k++) {
        const i = carried[k] as number;
        if (kind[i] === IN_SCREW) {
          const s = (phi - (phi0[i] as number)) * SCREW.pitch + (offset[i] as number);
          const p = troughPoint(layout, s, 0.06 + 0.03 * spreadA(i));
          const z = (spreadB(i) - 0.5) * 0.06;
          const g = Math.min(1, ((phi - (phi0[i] as number)) * SCREW.pitch) / GLIDE);
          const w = g * g * (3 - 2 * g);
          water.x[i] = (pickX[i] as number) + (p.x - (pickX[i] as number)) * w;
          water.y[i] = (pickY[i] as number) + (p.y - (pickY[i] as number)) * w;
          water.z[i] = (pickZ[i] as number) + (z - (pickZ[i] as number)) * w;
        } else {
          const p = pipePoint(layout.pipe, pipeFraction[i] as number);
          water.x[i] = p.x;
          water.y[i] = p.y;
          water.z[i] = p.z;
        }
      }
    },

    reset() {
      crank = CRANK.initial;
      tilt = TILT.initial;
      immersion = IMMERSION.initial;
      phi = rng.next();
      nextScoop = Math.ceil(phi);
      water.reset();
      layout = layoutFor(tilt, immersion);
      placeUpperTank();
      water.fill(lowerTank, WATER.count);
      kind.fill(NOT_CARRIED);
      carriedCount = 0;
      drainDebt = 0;
      deliveredParticles = 0;
      scoopedParticles = 0;
      clock = 0;
      clearWindow();
    },

    get metrics(): Metrics {
      const span = windowSeconds();
      const delivered = sum(binDelivered) * WATER.unitVolume;
      return {
        crankSpeed: crank,
        rotationSpeed: crank * GEAR_RATIO,
        turns: phi,
        tilt,
        immersion,
        liftHeight: SCREW.length * Math.sin(tilt),
        pocketVolume: capacity() * WATER.unitVolume,
        flowRate: span > BIN_SECONDS ? delivered / span : 0,
        flowPerTurn: flowPerTurn(),
        liftedVolume: deliveredParticles * WATER.unitVolume,
        scoopedVolume: scoopedParticles * WATER.unitVolume,
        inScrewVolume: Math.max(0, scoopedParticles - deliveredParticles) * WATER.unitVolume,
        lowerDepth: lowerTank.depth,
        upperDepth: upperTank.depth,
        lostVolume: water.lost * WATER.unitVolume,
        time: clock,
      };
    },

    get criterion() {
      const span = windowSeconds();
      const perTurn = flowPerTurn();
      const nominal = capacity() * WATER.unitVolume;
      const turns = sum(binTurns);
      const met = span >= (WINDOW_BINS - 1) * BIN_SECONDS && turns >= 2 && Math.abs(perTurn - nominal) <= TOLERANCE * nominal;
      const flow = span > 0 ? (sum(binDelivered) * WATER.unitVolume) / span : 0;
      const detail = `${(flow * 1000).toFixed(2)} L/s at ${(crank * GEAR_RATIO).toFixed(2)} rad/s: ${(perTurn * 1000).toFixed(2)} L per turn against ${(nominal * 1000).toFixed(2)} L`;
      return { met, detail };
    },
  };

  water.fill(lowerTank, WATER.count);
  return model;
}
