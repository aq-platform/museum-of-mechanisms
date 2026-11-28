import { meshedAngle, speedRatio } from "../../lib/parts/involute";
import type { GearSpec } from "../../lib/parts/involute";
import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

/** Gear module shared by every tooth in the box, in metres. */
export const MODULE = 0.012;
/** Teeth of the input gear and of the countershaft gear it drives, which turns the countershaft all the time. */
export const INPUT_TEETH = 24;
export const COUNTER_DRIVEN_TEETH = 36;
/** Teeth of the reverse idler. */
export const IDLER_TEETH = 18;
/** Every pair on the countershaft and the main shaft has this many teeth between them, so one centre distance serves all. */
export const PAIR_TEETH = 60;
/** Distance between the main shaft and the countershaft, metres. */
export const AXIS_DISTANCE = (PAIR_TEETH * MODULE) / 2;

/** The shifter positions: neutral, five forward gears and reverse. Also the option ids of the shifter control. */
export const POSITIONS = ["N", "1", "2", "3", "4", "5", "R"] as const;
export type Position = (typeof POSITIONS)[number];
export type GearId = Exclude<Position, "N">;

export interface GearDef {
  readonly id: GearId;
  /** Teeth of the gear fixed to the countershaft, and of the gear that spins free on the main shaft. */
  readonly counterTeeth: number;
  readonly mainTeeth: number;
  /** Which sleeve engages it (0: 1-2, 1: 3-4, 2: 5-R) and to which side of that sleeve the gear sits (-1 or +1). */
  readonly sleeve: 0 | 1 | 2;
  readonly side: -1 | 1;
}

export const GEARS: readonly GearDef[] = [
  { id: "1", counterTeeth: 18, mainTeeth: 42, sleeve: 0, side: -1 },
  { id: "2", counterTeeth: 25, mainTeeth: 35, sleeve: 0, side: 1 },
  { id: "3", counterTeeth: 31, mainTeeth: 29, sleeve: 1, side: -1 },
  { id: "4", counterTeeth: 36, mainTeeth: 24, sleeve: 1, side: 1 },
  { id: "5", counterTeeth: 39, mainTeeth: 21, sleeve: 2, side: -1 },
  { id: "R", counterTeeth: 20, mainTeeth: 40, sleeve: 2, side: 1 },
];

/** Sleeve travel in units of the full stroke: the cone touches at CONTACT, the dog teeth are fully in at 1. */
export const CONTACT = 0.5;

/** Engine (input) speed at the start, and the range of the control, rad/s. */
export const DEFAULT_ENGINE_SPEED = 12;
export const ENGINE_MIN = 4;
export const ENGINE_MAX = 30;
/** How fast the engine speeds up or slows down while a gear is engaged, rad/s². */
export const ENGINE_ACCEL = 12;
/** The synchro cone drags the input side towards the speed of the sleeve at this rate, rad/s². */
export const SYNC_ACCEL = 6;
/** The dog teeth may only slide in when the speed difference is below this, rad/s. */
export const ENGAGE_TOLERANCE = 0.01;
/** A gear that would turn the engine faster than this is refused, rad/s. */
export const OVERREV_SPEED = 45;
/** Time for a sleeve to move through its whole stroke, seconds. */
export const STROKE_SECONDS = 0.5;
/** Road drag on the output shaft while no gear is engaged: proportional (1/s) and constant (rad/s²). */
const DRAG_LINEAR = 0.2;
const DRAG_CONSTANT = 0.4;
/** Largest ratio error accepted by the criterion, output speed over input speed. */
export const RATIO_TOLERANCE = 1e-6;

const spec = (teeth: number): GearSpec => ({ teeth, module: MODULE });

/** Position of the reverse idler relative to the countershaft axis (x across the box, y up), metres. The main shaft is at (0, AXIS_DISTANCE). */
export function idlerPosition(): { x: number; y: number } {
  const reverse = GEARS[5] as GearDef;
  const toCounter = ((reverse.counterTeeth + IDLER_TEETH) * MODULE) / 2;
  const toMain = ((reverse.mainTeeth + IDLER_TEETH) * MODULE) / 2;
  const y = (AXIS_DISTANCE ** 2 + toCounter ** 2 - toMain ** 2) / (2 * AXIS_DISTANCE);
  return { x: Math.sqrt(toCounter ** 2 - y ** 2), y };
}

const IDLER = idlerPosition();
const COUNTER_TO_IDLER = Math.atan2(IDLER.y, IDLER.x);
const IDLER_TO_MAIN = Math.atan2(AXIS_DISTANCE - IDLER.y, -IDLER.x);

/** Countershaft angle for an input shaft angle: the input gear is on the main axis, the countershaft below it. */
export function counterAngle(inputAngle: number): number {
  return meshedAngle(INPUT_TEETH, COUNTER_DRIVEN_TEETH, inputAngle, -Math.PI / 2);
}

/** Angle of the reverse idler for a countershaft angle. */
export function idlerAngle(counter: number): number {
  const reverse = GEARS[5] as GearDef;
  return meshedAngle(reverse.counterTeeth, IDLER_TEETH, counter, COUNTER_TO_IDLER);
}

/** Angle of the free main-shaft gear of `gear` for a countershaft angle, from the tooth counts alone. */
export function freeGearAngle(gear: GearDef, counter: number): number {
  if (gear.id === "R") return meshedAngle(IDLER_TEETH, gear.mainTeeth, idlerAngle(counter), IDLER_TO_MAIN);
  return meshedAngle(gear.counterTeeth, gear.mainTeeth, counter, Math.PI / 2);
}

/** Output shaft speed over input shaft speed in `gear`, multiplied out through every mesh (negative: the output turns backwards). */
export function gearRatio(gear: GearDef): number {
  let ratio = speedRatio(spec(INPUT_TEETH), spec(COUNTER_DRIVEN_TEETH));
  if (gear.id === "R") {
    ratio *= speedRatio(spec(gear.counterTeeth), spec(IDLER_TEETH));
    ratio *= speedRatio(spec(IDLER_TEETH), spec(gear.mainTeeth));
  } else {
    ratio *= speedRatio(spec(gear.counterTeeth), spec(gear.mainTeeth));
  }
  return ratio;
}

const gearOf = (id: GearId): GearDef => GEARS.find((g) => g.id === id) as GearDef;

/** What the box is doing: a gear is engaged, or a sleeve is on its way out, in, or the speeds are being matched. */
export type Phase = "engaged" | "releasing" | "neutral" | "approaching" | "synchronising" | "engaging";

export interface GearboxModel extends ExhibitModel {
  /** Where the visitor has put the shifter. */
  selected: Position;
  /** The speed the engine settles at while a gear is engaged, rad/s. */
  engineSpeed: number;
  readonly phase: Phase;
  /** The gear being engaged or engaged, null in neutral. */
  readonly gear: GearDef | null;
  /** Position of each sleeve, -1 (engaged with its low gear) to +1 (its high gear); 0 is centred. */
  readonly sleeves: readonly [number, number, number];
  readonly inputSpeed: number;
  readonly inputAngle: number;
  readonly outputAngle: number;
  /** Counters for sounds: dog teeth sliding in, sleeves leaving a gear, cones touching. */
  readonly engagements: number;
  readonly releases: number;
  readonly contacts: number;
  /** A shift is waiting because the speeds cannot be matched yet (reverse while moving, or an over-revving gear). */
  readonly blocked: boolean;
}

export function createModel(rng: RngStream): GearboxModel {
  let selected: Position = "1";
  let engineSpeed = DEFAULT_ENGINE_SPEED;
  let phase: Phase = "engaged";
  let gear: GearDef | null = gearOf("1");
  const sleeves: [number, number, number] = [-1, 0, 0];
  let inputAngle = 0;
  let inputSpeed = 0;
  let outputAngle = 0;
  let outputSpeed = 0;
  let lockOffset = 0;
  let engagements = 0;
  let releases = 0;
  let contacts = 0;
  let blocked = false;
  let syncSlip = 0;
  let syncStartSlip = 0;
  let syncElapsed = 0;
  let lastSyncTime = 0;
  let lastEngageSlip = 0;
  let maxEngageSlip = 0;
  let maxRatioError = 0;
  let ratioError = 0;
  let outputRatio = 0;

  const lockedOutputAngle = (): number => freeGearAngle(gear as GearDef, counterAngle(inputAngle)) + lockOffset;

  const begin = (): void => {
    selected = "1";
    engineSpeed = DEFAULT_ENGINE_SPEED;
    phase = "engaged";
    gear = gearOf("1");
    sleeves[0] = -1;
    sleeves[1] = 0;
    sleeves[2] = 0;
    inputAngle = rng.range(0, 2 * Math.PI);
    inputSpeed = DEFAULT_ENGINE_SPEED;
    lockOffset = 0;
    lockOffset = rng.range(0, 2 * Math.PI) - lockedOutputAngle();
    outputAngle = lockedOutputAngle();
    outputSpeed = inputSpeed * gearRatio(gear);
    engagements = 0;
    releases = 0;
    contacts = 0;
    blocked = false;
    syncSlip = 0;
    syncStartSlip = 0;
    syncElapsed = 0;
    lastSyncTime = 0;
    lastEngageSlip = 0;
    maxEngageSlip = 0;
    maxRatioError = 0;
    ratioError = 0;
    outputRatio = gearRatio(gear);
  };

  const coast = (dt: number): void => {
    const drop = (DRAG_LINEAR * Math.abs(outputSpeed) + DRAG_CONSTANT) * dt;
    outputSpeed = Math.abs(outputSpeed) <= drop ? 0 : outputSpeed - Math.sign(outputSpeed) * drop;
  };

  const moveSleeve = (index: 0 | 1 | 2, target: number, dt: number): boolean => {
    const reach = dt / STROKE_SECONDS;
    const delta = target - (sleeves[index] as number);
    sleeves[index] = Math.abs(delta) <= reach ? target : (sleeves[index] as number) + Math.sign(delta) * reach;
    return sleeves[index] === target;
  };

  /** The input speed that makes `g` turn as fast as the output shaft right now. */
  const matchSpeed = (g: GearDef): number => outputSpeed / gearRatio(g);

  const permitted = (g: GearDef): boolean => {
    const match = matchSpeed(g);
    return match >= 0 && match <= OVERREV_SPEED;
  };

  const startRelease = (): void => {
    phase = "releasing";
    releases++;
  };

  const advance = (dt: number): void => {
    const g = gear;
    switch (phase) {
      case "engaged": {
        const g1 = g as GearDef;
        if (selected !== g1.id) {
          startRelease();
          coast(dt);
          break;
        }
        const reach = ENGINE_ACCEL * dt;
        const gap = engineSpeed - inputSpeed;
        inputSpeed = Math.abs(gap) <= reach ? engineSpeed : inputSpeed + Math.sign(gap) * reach;
        break;
      }
      case "releasing": {
        coast(dt);
        if (moveSleeve((g as GearDef).sleeve, 0, dt)) {
          phase = "neutral";
          gear = null;
        }
        break;
      }
      case "neutral": {
        coast(dt);
        blocked = false;
        if (selected === "N") break;
        const want = gearOf(selected);
        if (permitted(want)) {
          gear = want;
          phase = "approaching";
        } else {
          blocked = true;
        }
        break;
      }
      case "approaching": {
        coast(dt);
        const want = g as GearDef;
        if (selected !== want.id) {
          startRelease();
          break;
        }
        if (moveSleeve(want.sleeve, want.side * CONTACT, dt)) {
          phase = "synchronising";
          contacts++;
          syncElapsed = 0;
          syncStartSlip = Math.abs(inputSpeed - matchSpeed(want));
        }
        break;
      }
      case "synchronising": {
        coast(dt);
        const want = g as GearDef;
        if (selected !== want.id) {
          startRelease();
          break;
        }
        syncElapsed += dt;
        const gap = matchSpeed(want) - inputSpeed;
        const pull = SYNC_ACCEL * dt;
        if (Math.abs(gap) <= pull) {
          // The cone has brought the input side to the speed of the sleeve: the dog teeth may slide in.
          inputSpeed = matchSpeed(want);
          lastSyncTime = syncElapsed;
          syncSlip = 0;
          lastEngageSlip = Math.abs(inputSpeed * gearRatio(want) - outputSpeed);
          maxEngageSlip = Math.max(maxEngageSlip, lastEngageSlip);
          lockOffset = 0;
          lockOffset = outputAngle - lockedOutputAngle();
          phase = "engaging";
        } else {
          inputSpeed += Math.sign(gap) * pull;
        }
        break;
      }
      case "engaging": {
        coast(dt);
        const want = g as GearDef;
        inputSpeed = matchSpeed(want);
        if (moveSleeve(want.sleeve, want.side, dt)) {
          phase = "engaged";
          engagements++;
        }
        break;
      }
    }
    if (phase === "synchronising") syncSlip = Math.abs(matchSpeed(g as GearDef) - inputSpeed);
    else syncSlip = 0;
  };

  const m: GearboxModel = {
    get selected() {
      return selected;
    },
    set selected(value) {
      selected = value;
    },
    get engineSpeed() {
      return engineSpeed;
    },
    set engineSpeed(value) {
      engineSpeed = value;
    },
    get phase() {
      return phase;
    },
    get gear() {
      return gear;
    },
    get sleeves() {
      return sleeves;
    },
    get inputSpeed() {
      return inputSpeed;
    },
    get inputAngle() {
      return inputAngle;
    },
    get outputAngle() {
      return outputAngle;
    },
    get engagements() {
      return engagements;
    },
    get releases() {
      return releases;
    },
    get contacts() {
      return contacts;
    },
    get blocked() {
      return blocked;
    },
    step(dt) {
      advance(dt);
      inputAngle += inputSpeed * dt;
      const coupled = phase === "engaged" || phase === "engaging";
      if (coupled) {
        // The output shaft is carried by the engaged gear: its speed is whatever the meshing teeth make it.
        const next = lockedOutputAngle();
        outputSpeed = (next - outputAngle) / dt;
        outputAngle = next;
      } else {
        outputAngle += outputSpeed * dt;
      }
      if (phase === "engaged" && gear !== null && inputSpeed > 1e-9) {
        outputRatio = outputSpeed / inputSpeed;
        ratioError = Math.abs(outputRatio - gearRatio(gear));
        maxRatioError = Math.max(maxRatioError, ratioError);
      } else if (phase !== "engaged") {
        outputRatio = 0;
        ratioError = 0;
      }
    },
    reset() {
      begin();
    },
    get metrics(): Metrics {
      const engaged = phase === "engaged" && gear !== null;
      return {
        inputSpeed,
        outputSpeed,
        counterSpeed: inputSpeed * speedRatio(spec(INPUT_TEETH), spec(COUNTER_DRIVEN_TEETH)),
        outputRatio,
        expectedRatio: engaged ? gearRatio(gear as GearDef) : 0,
        ratioError,
        maxRatioError,
        engagedGear: engaged ? (gear as GearDef).id === "R" ? -1 : Number((gear as GearDef).id) : 0,
        selectedGear: selected === "N" ? 0 : selected === "R" ? -1 : Number(selected),
        phase,
        shiftBlocked: blocked,
        syncSlip,
        syncStartSlip,
        lastSyncTime,
        lastEngageSlip,
        maxEngageSlip,
        engagements,
        inputAngle,
        outputAngle,
        gearRatios: GEARS.map(gearRatio),
      };
    },
    get criterion() {
      const ratioOk = maxRatioError <= RATIO_TOLERANCE;
      const syncOk = maxEngageSlip <= ENGAGE_TOLERANCE;
      return {
        met: ratioOk && syncOk,
        detail: `gear ${gear?.id ?? "N"} (${phase}), ratio error max ${maxRatioError.toExponential(2)} (limit ${RATIO_TOLERANCE}), engage slip max ${maxEngageSlip.toExponential(2)} rad/s (limit ${ENGAGE_TOLERANCE})`,
      };
    },
  };
  begin();
  return m;
}
