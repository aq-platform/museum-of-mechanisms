import type { Metrics } from "../../core/registry";
import type { ExhibitModel } from "../types";

/** Rows on one sheet of paper; the engine is reloaded for a fresh sheet after the last one. */
export const SHEET_ROWS = 40;
export const COEFFICIENT_A = { min: -5, max: 5, start: 1 } as const;
export const COEFFICIENT_B = { min: -9, max: 9, start: 2 } as const;
export const COEFFICIENT_C = { min: -20, max: 20, start: 3 } as const;
export const CRANK_SPEED = { min: 0.5, max: 8, start: Math.PI } as const;

const TAU = 2 * Math.PI;

/** Babbage's method: three columns that only ever add, tabulating f(n) = a·n² + b·n + c. */
export interface DifferenceEngineModel extends ExhibitModel {
  coefficientA: number;
  coefficientB: number;
  coefficientC: number;
  /** Crank speed in rad/s; one turn of the crank is one cycle of the engine. */
  crankSpeed: number;
  /** Column values: f(n), the first difference and the constant second difference. */
  readonly columns: readonly [number, number, number];
  readonly crankAngle: number;
  /** Completed cycles since the start (never cleared by a new sheet). */
  readonly cycles: number;
  readonly sheets: number;
  /** Values printed on the current sheet, in order. */
  readonly printed: readonly number[];
  /** Loads the columns with f(0), f(1) - f(0) and 2a, and starts a clean sheet. */
  reload(): void;
}

const clampInt = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(v)));

export function createModel(): DifferenceEngineModel {
  let a: number = COEFFICIENT_A.start;
  let b: number = COEFFICIENT_B.start;
  let c: number = COEFFICIENT_C.start;
  let speed: number = CRANK_SPEED.start;
  let angle = 0;
  let cycles = 0;
  let sheets = 0;
  let printedTotal = 0;
  let wrongTotal = 0;
  let d0 = 0;
  let d1 = 0;
  let d2 = 0;
  let printed: number[] = [];

  /** The quadratic evaluated directly, to check what the columns printed. */
  const direct = (n: number): number => a * n * n + b * n + c;

  const load = (): void => {
    d0 = c;
    d1 = a + b;
    d2 = 2 * a;
    printed = [];
  };

  const commit = (): void => {
    if (printed.length >= SHEET_ROWS) {
      load();
      sheets += 1;
    }
    if (d0 !== direct(printed.length)) wrongTotal += 1;
    printed.push(d0);
    printedTotal += 1;
    d0 += d1;
    d1 += d2;
    cycles += 1;
  };

  const m: DifferenceEngineModel = {
    get coefficientA() {
      return a;
    },
    set coefficientA(v) {
      a = clampInt(v, COEFFICIENT_A.min, COEFFICIENT_A.max);
      load();
    },
    get coefficientB() {
      return b;
    },
    set coefficientB(v) {
      b = clampInt(v, COEFFICIENT_B.min, COEFFICIENT_B.max);
      load();
    },
    get coefficientC() {
      return c;
    },
    set coefficientC(v) {
      c = clampInt(v, COEFFICIENT_C.min, COEFFICIENT_C.max);
      load();
    },
    get crankSpeed() {
      return speed;
    },
    set crankSpeed(v) {
      speed = Math.min(CRANK_SPEED.max, Math.max(CRANK_SPEED.min, v));
    },
    get columns() {
      return [d0, d1, d2] as const;
    },
    get crankAngle() {
      return angle;
    },
    get cycles() {
      return cycles;
    },
    get sheets() {
      return sheets;
    },
    get printed() {
      return printed;
    },
    reload: load,
    step(dt) {
      angle += speed * dt;
      while (angle >= TAU) {
        angle -= TAU;
        commit();
      }
    },
    reset() {
      a = COEFFICIENT_A.start;
      b = COEFFICIENT_B.start;
      c = COEFFICIENT_C.start;
      speed = CRANK_SPEED.start;
      angle = 0;
      cycles = 0;
      sheets = 0;
      printedTotal = 0;
      wrongTotal = 0;
      load();
    },
    get metrics(): Metrics {
      return {
        coefficientA: a,
        coefficientB: b,
        coefficientC: c,
        crankSpeed: speed,
        crankAngle: angle,
        cycles,
        sheets,
        valueColumn: d0,
        firstDifferenceColumn: d1,
        secondDifferenceColumn: d2,
        rowsPrinted: printedTotal,
        wrongValues: wrongTotal,
        printedValues: printed.slice(),
        expectedValues: printed.map((_, n) => direct(n)),
      };
    },
    get criterion() {
      const met = printedTotal > 0 && wrongTotal === 0;
      return { met, detail: `${printedTotal} values printed, ${wrongTotal} differ from ${a}n² + ${b}n + ${c}` };
    },
  };
  load();
  return m;
}
