import { describe, expect, it } from "vitest";
import { BITS, CARRY_TIME, CYCLE_MAX, CYCLE_MIN, DATA_BITS, FEED_TIME, PAIRS, createModel } from "./model";
import type { AdderModel } from "./model";

const DT = 1 / 120;

function run(model: AdderModel, seconds: number): void {
  const steps = Math.round(seconds * 120);
  for (let i = 0; i < steps; i++) model.step(DT);
}

const num = (model: AdderModel, key: string): number => model.metrics[key] as number;

/** Runs until one more addition has been recorded, and returns its metrics. */
function addOnce(model: AdderModel, a: number, b: number): Record<string, unknown> {
  model.mode = "manual";
  model.inputA = a;
  model.inputB = b;
  // The pair being loaded now belongs to the previous cycle's request; wait for the cycle that uses ours.
  const target = (): boolean => num(model, "inputA") === a && num(model, "inputB") === b;
  let guard = 0;
  while (!target()) {
    model.step(DT);
    if (++guard > 120 * 30) throw new Error("the machine never loaded the pair");
  }
  const before = num(model, "additions");
  while (num(model, "additions") === before) {
    model.step(DT);
    if (++guard > 120 * 60) throw new Error("the machine never settled");
  }
  return model.metrics;
}

describe("E38 marble binary adder, run through the model", () => {
  it("passes its criterion over 60 s at the default setting", () => {
    const model = createModel();
    run(model, 60);
    const m = model.metrics;
    expect(num(model, "additions")).toBeGreaterThanOrEqual(20);
    expect(m["errors"]).toBe(0);
    expect(model.criterion.met).toBe(true);
    expect(m["sum"]).toBe(m["expectedSum"]);
  });

  it("passes at the fastest pace in sweep mode", () => {
    const model = createModel();
    model.cycleTime = CYCLE_MIN;
    run(model, 90);
    expect(num(model, "additions")).toBeGreaterThanOrEqual(40);
    expect(num(model, "errors")).toBe(0);
    expect(num(model, "pairsVerified")).toBe(num(model, "additions"));
    expect(model.criterion.met).toBe(true);
  });

  it("passes at the slowest pace and with the worst-case carry chain", () => {
    const model = createModel();
    model.cycleTime = CYCLE_MAX;
    model.mode = "manual";
    model.inputA = 15;
    model.inputB = 15;
    run(model, 120);
    expect(num(model, "additions")).toBeGreaterThanOrEqual(15);
    expect(num(model, "errors")).toBe(0);
    expect(model.metrics["sum"]).toBe(30);
    expect(model.metrics["bits"]).toEqual([0, 1, 1, 1, 1]);
    expect(model.criterion.met).toBe(true);
  });

  it("adds correctly for all 256 input pairs", () => {
    const model = createModel();
    model.cycleTime = CYCLE_MIN;
    for (let b = 0; b < 16; b++) {
      for (let a = 0; a < 16; a++) {
        const m = addOnce(model, a, b);
        expect(m["sum"], `${a} + ${b}`).toBe(a + b);
        expect(m["sumCorrect"], `${a} + ${b}`).toBe(true);
      }
    }
    expect(num(model, "pairsVerified")).toBe(PAIRS);
    expect(num(model, "errors")).toBe(0);
    expect(model.criterion.met).toBe(true);
  });

  it("reads the sum from the rockers, bit by bit", () => {
    const model = createModel();
    const m = addOnce(model, 9, 7);
    const bits = m["bits"] as number[];
    expect(bits).toHaveLength(BITS);
    expect(bits.reduce((sum, bit, j) => sum + bit * 2 ** j, 0)).toBe(16);
    expect(bits).toEqual([0, 0, 0, 0, 1]);
  });

  it("ripples a carry through every rocker, one chute at a time", () => {
    const model = createModel();
    addOnce(model, 15, 1);
    expect(num(model, "carries")).toBe(DATA_BITS);
    // A marble must fall, then roll down each chute in turn.
    expect(num(model, "settleTime")).toBeGreaterThan(FEED_TIME + DATA_BITS * CARRY_TIME);
  });

  it("adds nothing when B is zero, and drops no marble", () => {
    const model = createModel();
    addOnce(model, 11, 0);
    expect(num(model, "sum")).toBe(11);
    expect(num(model, "carries")).toBe(0);
    expect(model.marblesCollected).toBe(0);
  });

  it("counts every marble that finishes in the tray", () => {
    const model = createModel();
    addOnce(model, 3, 3);
    run(model, 1);
    expect(model.marblesCollected).toBeGreaterThanOrEqual(2);
    expect(num(model, "marblesInFlight")).toBe(0);
  });

  it("returns to the start on reset, controls included", () => {
    const model = createModel();
    const start = JSON.stringify(model.metrics);
    model.cycleTime = 5;
    addOnce(model, 5, 6);
    model.reset();
    expect(JSON.stringify(model.metrics)).toBe(start);
    expect(model.mode).toBe("sweep");
    expect(model.cycleTime).toBe(2.5);
  });
});
