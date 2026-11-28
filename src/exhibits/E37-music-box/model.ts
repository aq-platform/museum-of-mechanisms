import type { Metrics } from "../../core/registry";
import type { ExhibitModel } from "../../exhibits/types";

/** Slots around the cylinder: one revolution is one pass of the tune. */
export const SLOTS = 16;
/** Teeth in the comb, lowest first. */
export const TEETH = 8;
/** The tune must hold at least this many notes (spec section 4, E37). */
export const MIN_NOTES = 16;
/** Pinion and cylinder gear: the pinion turns RATIO times for each turn of the cylinder. */
export const GEAR_RATIO = 4;
export const SLOT_ANGLE = (2 * Math.PI) / SLOTS;
export const MOTOR_DEFAULT = 3.14;
export const MOTOR_MIN = 1;
export const MOTOR_MAX = 8;
/** Frequencies of the comb teeth, in hertz: C major pentatonic from C5 to E6. */
export const TOOTH_HERTZ: readonly number[] = [523.25, 587.33, 659.26, 783.99, 880, 1046.5, 1174.66, 1318.51];
/** How many recent plucks the model remembers for the view to play. */
export const PLUCK_MEMORY = 32;
/** Tooth index sounded in each slot of the original tune. */
export const MELODY: readonly number[] = [2, 4, 5, 7, 6, 4, 3, 1, 2, 4, 5, 4, 3, 1, 0, 2];

const RING_DECAY = 6;

export interface MusicBoxModel extends ExhibitModel {
  /** Pin rows by tooth (0 lowest), columns by slot. */
  readonly pins: boolean[][];
  /** Speed of the spring motor's output, rad/s. The cylinder turns at motorOmega / GEAR_RATIO. */
  motorOmega: number;
  /** Unwrapped cylinder angle, rad. */
  readonly angle: number;
  /** Pluck total, and the tooth of each of the last PLUCK_MEMORY plucks (index = count mod PLUCK_MEMORY). */
  readonly pluckCount: number;
  readonly pluckRing: readonly number[];
  /** Vibration amplitude of each tooth, 0-1, decaying after a pluck. */
  readonly ringing: readonly number[];
  readonly pinCount: number;
  setPin(tooth: number, slot: number, on: boolean): void;
  clearPins(): void;
  restoreMelody(): void;
}

function melodyPins(): boolean[][] {
  const pins = Array.from({ length: TEETH }, () => new Array<boolean>(SLOTS).fill(false));
  MELODY.forEach((tooth, slot) => {
    const row = pins[tooth];
    if (row !== undefined) row[slot] = true;
  });
  return pins;
}

export function createModel(): MusicBoxModel {
  let pins = melodyPins();
  let angle = 0;
  let lastSlot = -1;
  let notesPlayed = 0;
  let notesThisTurn = 0;
  let notesLastTurn = -1;
  let lastHertz = 0;
  let pluckCount = 0;
  const ring = new Array<number>(PLUCK_MEMORY).fill(0);
  const ringing = new Array<number>(TEETH).fill(0);

  const countPins = (): number => pins.reduce((n, row) => n + row.filter(Boolean).length, 0);

  const m: MusicBoxModel = {
    get pins() {
      return pins;
    },
    motorOmega: MOTOR_DEFAULT,
    get angle() {
      return angle;
    },
    get pluckCount() {
      return pluckCount;
    },
    pluckRing: ring,
    ringing,
    get pinCount() {
      return countPins();
    },
    setPin(tooth, slot, on) {
      const row = pins[tooth];
      if (row !== undefined && slot >= 0 && slot < SLOTS) row[slot] = on;
    },
    clearPins() {
      pins = pins.map((row) => row.map(() => false));
    },
    restoreMelody() {
      pins = melodyPins();
    },
    step(dt) {
      angle += (m.motorOmega / GEAR_RATIO) * dt;
      const slot = Math.floor(angle / SLOT_ANGLE);
      while (lastSlot < slot) {
        lastSlot++;
        const column = lastSlot % SLOTS;
        if (column === 0 && lastSlot > 0) {
          notesLastTurn = notesThisTurn;
          notesThisTurn = 0;
        }
        for (let tooth = 0; tooth < TEETH; tooth++) {
          if (pins[tooth]?.[column] !== true) continue;
          ring[pluckCount % PLUCK_MEMORY] = tooth;
          pluckCount++;
          notesPlayed++;
          notesThisTurn++;
          ringing[tooth] = 1;
          lastHertz = TOOTH_HERTZ[tooth] ?? 0;
        }
      }
      const fade = Math.exp(-RING_DECAY * dt);
      for (let tooth = 0; tooth < TEETH; tooth++) ringing[tooth] = (ringing[tooth] ?? 0) * fade;
    },
    reset() {
      pins = melodyPins();
      m.motorOmega = MOTOR_DEFAULT;
      angle = 0;
      lastSlot = -1;
      notesPlayed = 0;
      notesThisTurn = 0;
      notesLastTurn = -1;
      lastHertz = 0;
      pluckCount = 0;
      ring.fill(0);
      ringing.fill(0);
    },
    get metrics(): Metrics {
      const cylinderOmega = m.motorOmega / GEAR_RATIO;
      const pinCount = countPins();
      const hertz: number[] = [];
      for (let slot = 0; slot < SLOTS; slot++) {
        for (let tooth = 0; tooth < TEETH; tooth++) if (pins[tooth]?.[slot] === true) hertz.push(TOOTH_HERTZ[tooth] ?? 0);
      }
      return {
        angle,
        cylinderOmega,
        motorOmega: m.motorOmega,
        gearRatio: GEAR_RATIO,
        revolutions: angle / (2 * Math.PI),
        pinCount,
        notesPlayed,
        notesLastTurn: Math.max(notesLastTurn, 0),
        plucksPerSecond: (pinCount * cylinderOmega) / (2 * Math.PI),
        lastNoteHertz: lastHertz,
        melodyHertz: hertz,
      };
    },
    get criterion() {
      // After a full turn, the notes actually plucked in it; before that, the pins that will pluck.
      const notes = notesLastTurn >= 0 ? notesLastTurn : countPins();
      return { met: notes >= MIN_NOTES, detail: `${notes} notes per turn, need ${MIN_NOTES}` };
    },
  };
  return m;
}
