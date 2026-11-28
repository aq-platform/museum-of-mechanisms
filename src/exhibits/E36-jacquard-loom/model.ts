import type { Metrics } from "../../core/registry";
import type { ExhibitModel } from "../types";

/** Warp threads, hooks and holes in a card. */
export const COLUMNS = 8;
/** Weft rows, and the punched cards on the chain: one card per pick. */
export const ROWS = 8;
export const CELLS = ROWS * COLUMNS;
const TAU = 2 * Math.PI;

/** How far the griffe lifts the hooks it holds, in metres. */
export const LIFT = 0.1;
/** Fractions of a crank turn at which the griffe starts to rise, and stops falling. The cards index after this. */
export const GRIFFE_START = 0.2;
export const GRIFFE_END = 0.8;
/** The shed is open widest at this fraction of the turn, and the weft is thrown then. */
export const PICK_PHASE = 0.5;
export const CRANK_DEFAULT = 3;
export const CRANK_MIN = 1.5;
export const CRANK_MAX = 8;

/** The starting design, rows from the top: a lozenge. */
const LOZENGE: readonly string[] = [
  "...##...",
  "..#..#..",
  ".#....#.",
  "#..##..#",
  "#..##..#",
  ".#....#.",
  "..#..#..",
  "...##...",
];

function lozenge(): Uint8Array {
  const cells = new Uint8Array(CELLS);
  LOZENGE.forEach((line, r) => {
    for (let c = 0; c < COLUMNS; c++) cells[r * COLUMNS + c] = line[c] === "#" ? 1 : 0;
  });
  return cells;
}

export interface JacquardModel extends ExhibitModel {
  /** Crank speed, rad/s. One turn of the crank is one pick of the weft. */
  crankOmega: number;
  /** Unwrapped crank angle, rad. */
  readonly angle: number;
  /** Whole crank turns done, and picks woven so far. */
  readonly turns: number;
  readonly picks: number;
  /** The card (0-7) the needles are reading in the current turn, and the unwrapped angle of the card cylinder, rad. */
  readonly cardIndex: number;
  readonly cylinderAngle: number;
  /** Height of the griffe above its rest, m. */
  readonly griffeHeight: number;
  /** The visitor's pattern, row by row, 1 = the thread shows. */
  readonly pattern: Uint8Array;
  /** The punched cards: card r has a hole in column c where the pattern of row r asks for one. */
  readonly cards: Uint8Array;
  /** Which hooks hold the griffe in this turn (the needles found a hole), and how high each hook stands, m. */
  readonly engaged: Uint8Array;
  readonly hookHeights: readonly number[];
  /** The woven cloth, one row per card, 1 where the warp thread was lifted over the weft; `woven` marks rows that exist. */
  readonly cloth: Uint8Array;
  readonly woven: Uint8Array;
  /** Bump when the cards (`punchVersion`) or the cloth (`clothVersion`) change, so the view redraws only then. */
  readonly punchVersion: number;
  readonly clothVersion: number;
  readonly mismatchedCells: number;
  setCell(row: number, column: number, on: boolean): void;
  clearPattern(): void;
  restorePattern(): void;
}

const smooth = (x: number): number => x * x * (3 - 2 * x);

export function createModel(): JacquardModel {
  const pattern = lozenge();
  const cards = new Uint8Array(CELLS);
  const engaged = new Uint8Array(COLUMNS);
  const hookHeights = new Array<number>(COLUMNS).fill(0);
  const cloth = new Uint8Array(CELLS);
  const woven = new Uint8Array(ROWS);
  let angle = 0;
  let engagedTurn = -1;
  let pickedTurn = -1;
  let picks = 0;
  let griffe = 0;
  let punchVersion = 0;
  let clothVersion = 0;

  /** Punches card `row` from the pattern: a hole wherever the pattern is set. */
  const punch = (row: number): void => {
    for (let c = 0; c < COLUMNS; c++) cards[row * COLUMNS + c] = pattern[row * COLUMNS + c] === 1 ? 1 : 0;
    punchVersion++;
  };
  const punchAll = (): void => {
    for (let r = 0; r < ROWS; r++) punch(r);
  };

  const griffeAt = (phase: number): number =>
    phase <= GRIFFE_START || phase >= GRIFFE_END
      ? 0
      : (LIFT * (1 - Math.cos((TAU * (phase - GRIFFE_START)) / (GRIFFE_END - GRIFFE_START)))) / 2;

  const mismatches = (): number => {
    let n = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLUMNS; c++) {
        if (woven[r] !== 1 || cloth[r * COLUMNS + c] !== pattern[r * COLUMNS + c]) n++;
      }
    }
    return n;
  };

  const state = (): { turn: number; phase: number } => {
    const turn = Math.floor(angle / TAU);
    return { turn, phase: angle / TAU - turn };
  };

  const m: JacquardModel = {
    crankOmega: CRANK_DEFAULT,
    get angle() {
      return angle;
    },
    get turns() {
      return state().turn;
    },
    get picks() {
      return picks;
    },
    get cardIndex() {
      return state().turn % ROWS;
    },
    get cylinderAngle() {
      const { turn, phase } = state();
      const indexing = phase <= GRIFFE_END ? 0 : smooth((phase - GRIFFE_END) / (1 - GRIFFE_END));
      return (turn + indexing) * (TAU / ROWS);
    },
    get griffeHeight() {
      return griffe;
    },
    pattern,
    cards,
    engaged,
    hookHeights,
    cloth,
    woven,
    get punchVersion() {
      return punchVersion;
    },
    get clothVersion() {
      return clothVersion;
    },
    get mismatchedCells() {
      return mismatches();
    },
    setCell(row, column, on) {
      if (row < 0 || row >= ROWS || column < 0 || column >= COLUMNS) return;
      pattern[row * COLUMNS + column] = on ? 1 : 0;
      punch(row);
    },
    clearPattern() {
      pattern.fill(0);
      punchAll();
    },
    restorePattern() {
      pattern.set(lozenge());
      punchAll();
    },
    step(dt) {
      angle += m.crankOmega * dt;
      const { turn, phase } = state();
      // At the start of a turn the needles read the next card: a hole lets its hook stay under the griffe.
      if (engagedTurn < turn) {
        engagedTurn = turn;
        const card = turn % ROWS;
        for (let c = 0; c < COLUMNS; c++) engaged[c] = cards[card * COLUMNS + c] ?? 0;
      }
      griffe = griffeAt(phase);
      for (let c = 0; c < COLUMNS; c++) hookHeights[c] = engaged[c] === 1 ? griffe : 0;
      // With the shed open widest the weft goes in: a warp thread lifted past half the stroke shows over it.
      if (pickedTurn < turn && phase >= PICK_PHASE) {
        pickedTurn = turn;
        const row = turn % ROWS;
        for (let c = 0; c < COLUMNS; c++) cloth[row * COLUMNS + c] = (hookHeights[c] ?? 0) > LIFT / 2 ? 1 : 0;
        woven[row] = 1;
        picks++;
        clothVersion++;
      }
    },
    reset() {
      pattern.set(lozenge());
      punchAll();
      engaged.fill(0);
      hookHeights.fill(0);
      cloth.fill(0);
      woven.fill(0);
      m.crankOmega = CRANK_DEFAULT;
      angle = 0;
      engagedTurn = -1;
      pickedTurn = -1;
      picks = 0;
      griffe = 0;
      clothVersion++;
    },
    get metrics(): Metrics {
      let holes = 0;
      let lifted = 0;
      for (let i = 0; i < CELLS; i++) holes += cards[i] ?? 0;
      for (let c = 0; c < COLUMNS; c++) lifted += (hookHeights[c] ?? 0) > LIFT / 2 ? 1 : 0;
      return {
        crankOmega: m.crankOmega,
        picksPerSecond: m.crankOmega / TAU,
        angle,
        turns: state().turn,
        picks,
        cardIndex: m.cardIndex,
        holesPunched: holes,
        hooksLifted: lifted,
        griffeHeight: griffe,
        clothRows: woven.reduce((n, w) => n + w, 0),
        mismatchedCells: mismatches(),
        pattern: Array.from(pattern),
        cloth: Array.from(cloth),
      };
    },
    get criterion() {
      const wrong = mismatches();
      return { met: wrong === 0, detail: `${wrong} of ${CELLS} cloth cells differ from the pattern` };
    },
  };
  punchAll();
  return m;
}
