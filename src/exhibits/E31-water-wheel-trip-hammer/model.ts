/**
 * Water wheel and trip hammer (E31). Water runs from a reservoir through a gate and down a flume, falls from the lip
 * into the buckets of an overshot wheel and weighs down its descending side. The wheel turns the cam drum on its axle:
 * each lobe of the drum lifts the helve of a hammer, then slips away and lets the head fall onto the anvil.
 *
 * The water is real particles (water.ts, shared with E29). What turns the wheel is the weight of the water held in its
 * buckets, against friction and against the weight of the hammer the cam lifts. The speed is therefore never set: it is
 * whatever the torque balance gives. The hammer's strikes are counted when its head really reaches the anvil, and the
 * strikes per turn are measured from those counts, never computed from the lobe count.
 *
 * Wheel angles are measured clockwise from the top, seen from +z, in radians.
 */
import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";
import {
  BUCKET_CAPACITY,
  CAM_RISE,
  FLUME,
  GATE,
  HAMMER,
  HAMMER_MASS,
  HAMMER_MAX_ANGLE,
  LOBES,
  PARTICLE_MASS,
  PIPE,
  PIPE_SECONDS,
  DRAIN_SECONDS,
  SLOT_ANGLE,
  SLOT_RADIUS,
  SLOT_Z,
  TAIL_TANK,
  TWO_PI,
  UPPER_TANK,
  WATER,
  WHEEL,
  camAngle,
  pipePoint,
  spillAngle,
} from "./geometry";
import type { Vec3 } from "./geometry";
import { GRAVITY, ParticleWater } from "../E29-archimedes-screw/water";
import type { Basin } from "../E29-archimedes-screw/water";

/** Friction of the axle: a constant drag that does not vanish at low speed, and a drag in proportion to speed. */
const COULOMB_TORQUE = 0.6;
const COULOMB_SPEED = 0.03;
const VISCOUS_TORQUE = 4.5;
/** A falling helve counts as a strike when it reaches the anvil at least this fast, in rad/s. */
const STRIKE_MIN_SPEED = 0.3;
/** Rates are measured over WINDOW_BINS bins of BIN_SECONDS. */
const BIN_SECONDS = 0.5;
const WINDOW_BINS = 12;
/** The strikes per turn are measured over this many turns of the wheel, from the places of the last strikes. */
const TURN_WINDOW = 2;
/** The measured strikes per turn may differ from the lobe count by this much and the criterion still holds. */
const TOLERANCE = 0.25;

const NOT_CARRIED = 0;
const IN_FLUME = 1;
const IN_STREAM = 2;
const IN_BUCKET = 3;
const IN_PIPE = 4;

/** Cumulative arms of the first n slots of a bucket: the water in a bucket pulls with sin(a) * ARM_SIN + cos(a) * ARM_COS. */
const ARM_SIN: number[] = [0];
const ARM_COS: number[] = [0];
for (let j = 0; j < BUCKET_CAPACITY; j++) {
  const r = SLOT_RADIUS[j] as number;
  const d = SLOT_ANGLE[j] as number;
  ARM_SIN.push((ARM_SIN[j] as number) + r * Math.cos(d));
  ARM_COS.push((ARM_COS[j] as number) + r * Math.sin(d));
}
const MEAN_SQUARE_RADIUS = SLOT_RADIUS.reduce((s, r) => s + r * r, 0) / BUCKET_CAPACITY;

/** A count of events over a trailing window, in bins. */
class Counter {
  private readonly bins = new Float64Array(WINDOW_BINS);
  private head = 0;
  private binTime = 0;
  private filled = 0;

  add(n: number): void {
    this.bins[this.head] = (this.bins[this.head] as number) + n;
  }

  advance(dt: number): void {
    this.binTime += dt;
    if (this.binTime >= BIN_SECONDS) {
      this.binTime -= BIN_SECONDS;
      this.head = (this.head + 1) % WINDOW_BINS;
      this.bins[this.head] = 0;
      this.filled = Math.min(this.filled + 1, WINDOW_BINS - 1);
    }
  }

  /** Events per second over the window, 0 until a full bin has gone by. */
  rate(): number {
    const span = this.filled * BIN_SECONDS + this.binTime;
    if (span <= BIN_SECONDS) return 0;
    let sum = 0;
    for (let k = 0; k < WINDOW_BINS; k++) sum += this.bins[k] as number;
    return sum / span;
  }

  clear(): void {
    this.bins.fill(0);
    this.head = 0;
    this.binTime = 0;
    this.filled = 0;
  }
}

export interface WheelModel extends ExhibitModel {
  /** How far the gate is open, 0-1. */
  gate: number;
  /** Lobes on the cam drum. */
  lobes: number;
  /** Mass of the hammer, in kilograms. */
  hammerMass: number;
  readonly water: ParticleWater;
  readonly upperTank: Basin;
  readonly tailTank: Basin;
  /** Angle of the wheel in radians, clockwise from the start of its turn, without wrapping. */
  readonly wheelAngle: number;
  /** Angle of the helve above the anvil in radians. */
  readonly hammerAngle: number;
  /** Strikes of the hammer so far. */
  readonly strikes: number;
  /** Writes the places of the particles carried by the flume, the buckets and the pipe into `water.x/y/z`. Call before drawing. */
  placeCarried(): void;
}

export function createModel(rng: RngStream): WheelModel {
  // The stream is drawn in the same order here and in reset(): the start angle first, then the water's settling.
  const startTurn = rng.next();
  const water = new ParticleWater(WATER.count, WATER.unitVolume, rng);
  const upperTank = water.addBasin(UPPER_TANK.x0, UPPER_TANK.x1, UPPER_TANK.z0, UPPER_TANK.z1, UPPER_TANK.floorY);
  const tailTank = water.addBasin(TAIL_TANK.x0, TAIL_TANK.x1, TAIL_TANK.z0, TAIL_TANK.z1, TAIL_TANK.floorY);

  const sector = TWO_PI / WHEEL.buckets;
  const kind = new Uint8Array(WATER.count);
  const along = new Float64Array(WATER.count);
  const moving = new Int32Array(WATER.count);
  let movingCount = 0;
  const bucketIds = new Int32Array(WHEEL.buckets * BUCKET_CAPACITY);
  const bucketCount = new Int32Array(WHEEL.buckets);

  let gate: number = GATE.initial;
  let lobes: number = LOBES.initial;
  let hammerMass: number = HAMMER_MASS.initial;

  let turns = startTurn;
  let omega = 0;
  let beta = 0;
  let betaRate = 0;
  let lifting = false;
  let strikes = 0;
  let strikeSpeed = 0;
  let strikeEnergy = 0;
  let waterTorque = 0;
  let loadTorque = 0;
  let clock = 0;
  let flowDebt = 0;
  let drainDebt = 0;
  let released = 0;
  const lipCounter = new Counter();
  const strikeCounter = new Counter();
  /** The wheel's turn count at each of the latest strikes, oldest first. */
  let strikeTurns: number[] = [];

  const wheelAngle = (): number => turns * TWO_PI;
  const addMoving = (i: number, how: number): void => {
    kind[i] = how;
    moving[movingCount++] = i;
  };

  const clearTurnCount = (): void => {
    strikeTurns = [];
  };

  /** Strikes per turn of the wheel, from the latest TURN_WINDOW × lobes strikes: that many strikes over the turns between the first and the last. */
  const measuredStrikesPerTurn = (): number => {
    const span = TURN_WINDOW * lobes;
    if (strikeTurns.length <= span) return 0;
    const first = strikeTurns[strikeTurns.length - 1 - span] as number;
    const last = strikeTurns[strikeTurns.length - 1] as number;
    return last > first ? span / (last - first) : 0;
  };

  /** Puts particle i into bucket b, or into the next ones when it is full, or lets it fall off the wheel. */
  const intoBucket = (i: number, b: number): void => {
    for (let k = 0; k < 3; k++) {
      const target = (b + k) % WHEEL.buckets;
      const n = bucketCount[target] as number;
      if (n < BUCKET_CAPACITY) {
        bucketIds[target * BUCKET_CAPACITY + n] = i;
        bucketCount[target] = n + 1;
        kind[i] = IN_BUCKET;
        return;
      }
    }
    kind[i] = NOT_CARRIED;
    water.release(i, water.vx[i] as number, water.vy[i] as number, water.vz[i] as number);
  };

  const emitFromGate = (dt: number): void => {
    flowDebt += gate * FLUME.maxRate * dt;
    while (flowDebt >= 1) {
      const i = water.take(upperTank, FLUME.outlet.x, 0);
      if (i < 0) {
        flowDebt = 0;
        break;
      }
      flowDebt -= 1;
      along[i] = 0;
      addMoving(i, IN_FLUME);
    }
  };

  const hammerContactRate = (turnRate: number): number => ((turns * lobes) % 1 < CAM_RISE ? (HAMMER_MAX_ANGLE * lobes * turnRate) / CAM_RISE : 0);

  const advanceHammer = (dt: number, turnRate: number): void => {
    const cam = camAngle((turns * lobes) % 1);
    betaRate -= HAMMER.fallAcceleration * dt;
    beta += betaRate * dt;
    lifting = false;
    if (beta <= cam) {
      if (beta <= 0 && cam <= 0 && betaRate < -STRIKE_MIN_SPEED) {
        strikes++;
        strikeCounter.add(1);
        strikeTurns.push(turns);
        if (strikeTurns.length > TURN_WINDOW * LOBES.max + 1) strikeTurns.shift();
        strikeSpeed = -betaRate * HAMMER.headArm;
        strikeEnergy = 0.5 * hammerMass * strikeSpeed * strikeSpeed;
      }
      beta = cam;
      betaRate = hammerContactRate(turnRate);
      lifting = betaRate > 0;
    }
  };

  const model: WheelModel = {
    get gate() {
      return gate;
    },
    set gate(v: number) {
      gate = Math.min(GATE.max, Math.max(GATE.min, v));
    },
    get lobes() {
      return lobes;
    },
    set lobes(v: number) {
      const n = Math.min(LOBES.max, Math.max(LOBES.min, Math.round(v)));
      if (n === lobes) return;
      lobes = n;
      // A new drum: the helve rests on the anvil and the turn count starts again.
      beta = 0;
      betaRate = 0;
      lifting = false;
      clearTurnCount();
    },
    get hammerMass() {
      return hammerMass;
    },
    set hammerMass(v: number) {
      hammerMass = Math.min(HAMMER_MASS.max, Math.max(HAMMER_MASS.min, v));
    },
    water,
    upperTank,
    tailTank,
    get wheelAngle() {
      return wheelAngle();
    },
    get hammerAngle() {
      return beta;
    },
    get strikes() {
      return strikes;
    },

    step(dt) {
      // Water: gate, flume, stream.
      emitFromGate(dt);
      for (let k = 0; k < movingCount; ) {
        const i = moving[k] as number;
        let done = false;
        if (kind[i] === IN_FLUME) {
          along[i] = (along[i] as number) + dt / FLUME.seconds;
          if ((along[i] as number) >= 1) {
            water.x[i] = FLUME.lip.x;
            water.y[i] = FLUME.lip.y;
            water.z[i] = (((i * 0.7548776662466927) % 1) - 0.5) * 0.2;
            water.vx[i] = FLUME.lipSpeed;
            water.vy[i] = 0;
            water.vz[i] = 0;
            kind[i] = IN_STREAM;
            released++;
            lipCounter.add(1);
          }
        } else if (kind[i] === IN_STREAM) {
          const vy = (water.vy[i] as number) - GRAVITY * dt;
          water.vy[i] = vy;
          water.x[i] = (water.x[i] as number) + (water.vx[i] as number) * dt;
          const y = (water.y[i] as number) + vy * dt;
          water.y[i] = y;
          const dx = (water.x[i] as number) - WHEEL.cx;
          if (dx > -WHEEL.rimRadius && dx < WHEEL.rimRadius && y <= WHEEL.cy + Math.sqrt(WHEEL.rimRadius ** 2 - dx * dx)) {
            const a = Math.asin(dx / WHEEL.rimRadius);
            const phase = (((a - turns * TWO_PI) % TWO_PI) + TWO_PI) % TWO_PI;
            intoBucket(i, Math.floor(phase / sector) % WHEEL.buckets);
            done = true;
          } else if (y < WHEEL.cy - WHEEL.rimRadius) {
            kind[i] = NOT_CARRIED;
            water.release(i, water.vx[i] as number, vy, water.vz[i] as number);
            done = true;
          }
        } else if (kind[i] === IN_PIPE) {
          along[i] = (along[i] as number) + dt / PIPE_SECONDS;
          if ((along[i] as number) >= 1) {
            const end = PIPE[PIPE.length - 1] as Vec3;
            water.x[i] = end.x;
            water.y[i] = end.y;
            water.z[i] = end.z;
            kind[i] = NOT_CARRIED;
            water.release(i, 0, 0, 0);
            done = true;
          }
        }
        if (done) moving[k] = moving[--movingCount] as number;
        else k++;
      }

      // The tail race drains into the return pipe as a linear reservoir.
      drainDebt += (tailTank.count / DRAIN_SECONDS) * dt;
      while (drainDebt >= 1) {
        const i = water.take(tailTank, (PIPE[0] as Vec3).x, (PIPE[0] as Vec3).z);
        if (i < 0) {
          drainDebt = 0;
          break;
        }
        drainDebt -= 1;
        along[i] = 0;
        addMoving(i, IN_PIPE);
      }

      // The buckets: the pull of their water, and the spill of what has tipped.
      let pull = 0;
      let held = 0;
      for (let b = 0; b < WHEEL.buckets; b++) {
        let n = bucketCount[b] as number;
        if (n === 0) continue;
        const a = (((turns * TWO_PI + (b + 0.5) * sector) % TWO_PI) + TWO_PI) % TWO_PI;
        while (n > 0 && a >= spillAngle(n - 1) && a < Math.PI * 1.5) {
          n--;
          const i = bucketIds[b * BUCKET_CAPACITY + n] as number;
          const j = n;
          const at = a + (SLOT_ANGLE[j] as number);
          const r = SLOT_RADIUS[j] as number;
          water.x[i] = WHEEL.cx + r * Math.sin(at);
          water.y[i] = WHEEL.cy + r * Math.cos(at);
          water.z[i] = SLOT_Z[j] as number;
          kind[i] = NOT_CARRIED;
          water.release(i, omega * r * Math.cos(at), -omega * r * Math.sin(at), 0);
        }
        bucketCount[b] = n;
        pull += Math.sin(a) * (ARM_SIN[n] as number) + Math.cos(a) * (ARM_COS[n] as number);
        held += n;
      }
      waterTorque = PARTICLE_MASS * GRAVITY * pull;
      water.step(dt);

      // The wheel: water pulls it, friction and the hammer's weight hold it back.
      loadTorque = lifting ? hammerMass * GRAVITY * HAMMER.centreArm * ((HAMMER_MAX_ANGLE * lobes) / (CAM_RISE * TWO_PI)) : 0;
      const friction = COULOMB_TORQUE * Math.tanh(omega / COULOMB_SPEED) + VISCOUS_TORQUE * omega;
      const inertia = WHEEL.inertia + held * PARTICLE_MASS * MEAN_SQUARE_RADIUS;
      omega = Math.max(0, omega + ((waterTorque - loadTorque - friction) / inertia) * dt);
      turns += (omega * dt) / TWO_PI;

      advanceHammer(dt, omega / TWO_PI);
      clock += dt;
      lipCounter.advance(dt);
      strikeCounter.advance(dt);
    },

    placeCarried() {
      const a = (((turns * TWO_PI) % TWO_PI) + TWO_PI) % TWO_PI;
      for (let b = 0; b < WHEEL.buckets; b++) {
        const n = bucketCount[b] as number;
        const centre = a + (b + 0.5) * sector;
        for (let j = 0; j < n; j++) {
          const i = bucketIds[b * BUCKET_CAPACITY + j] as number;
          const at = centre + (SLOT_ANGLE[j] as number);
          const r = SLOT_RADIUS[j] as number;
          water.x[i] = WHEEL.cx + r * Math.sin(at);
          water.y[i] = WHEEL.cy + r * Math.cos(at);
          water.z[i] = SLOT_Z[j] as number;
        }
      }
      for (let k = 0; k < movingCount; k++) {
        const i = moving[k] as number;
        if (kind[i] === IN_FLUME) {
          const f = along[i] as number;
          water.x[i] = FLUME.outlet.x + (FLUME.lip.x - FLUME.outlet.x) * f;
          water.y[i] = FLUME.outlet.y + (FLUME.lip.y - FLUME.outlet.y) * f;
          water.z[i] = 0;
        } else if (kind[i] === IN_PIPE) {
          const p = pipePoint(along[i] as number);
          water.x[i] = p.x;
          water.y[i] = p.y;
          water.z[i] = p.z;
        }
      }
    },

    reset() {
      gate = GATE.initial;
      lobes = LOBES.initial;
      hammerMass = HAMMER_MASS.initial;
      turns = rng.next();
      water.reset();
      water.fill(upperTank, WATER.count);
      kind.fill(NOT_CARRIED);
      movingCount = 0;
      bucketCount.fill(0);
      omega = 0;
      beta = 0;
      betaRate = 0;
      lifting = false;
      strikes = 0;
      strikeSpeed = 0;
      strikeEnergy = 0;
      waterTorque = 0;
      loadTorque = 0;
      clock = 0;
      flowDebt = 0;
      drainDebt = 0;
      released = 0;
      lipCounter.clear();
      strikeCounter.clear();
      clearTurnCount();
    },

    get metrics(): Metrics {
      return {
        gate,
        waterFlow: lipCounter.rate() * WATER.unitVolume,
        wheelSpeed: omega,
        wheelTurns: turns,
        waterTorque,
        loadTorque,
        lobes,
        hammerMass,
        hammerAngle: beta,
        strikes,
        strikesPerTurn: measuredStrikesPerTurn(),
        strikeRate: strikeCounter.rate(),
        strikeSpeed,
        strikeEnergy,
        releasedVolume: released * WATER.unitVolume,
        upperDepth: upperTank.depth,
        tailDepth: tailTank.depth,
        lostVolume: water.lost * WATER.unitVolume,
        time: clock,
      };
    },

    get criterion() {
      const perTurn = measuredStrikesPerTurn();
      const measured = perTurn > 0;
      const met = measured && omega > 0.05 && lipCounter.rate() > 0 && Math.abs(perTurn - lobes) <= TOLERANCE;
      const detail = `${perTurn.toFixed(2)} strikes per turn against ${lobes} lobes at ${omega.toFixed(2)} rad/s, ${(lipCounter.rate() * WATER.unitVolume * 1000).toFixed(2)} L/s of water${measured ? "" : " (turns not yet measured)"}`;
      return { met, detail };
    },
  };

  water.fill(upperTank, WATER.count);
  return model;
}
