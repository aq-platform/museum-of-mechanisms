import { describe, expect, it } from "vitest";
import { createModel, SHEET_ROWS } from "./model";
import type { DifferenceEngineModel } from "./model";

const STEP = 1 / 120;

function run(m: DifferenceEngineModel, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(STEP);
}

/** Every value the model printed, compared with the formula evaluated directly from the metrics. */
function checkTable(m: DifferenceEngineModel, a: number, b: number, c: number): number {
  const printed = m.metrics["printedValues"] as number[];
  printed.forEach((v, n) => expect(v).toBe(a * n * n + b * n + c));
  expect(m.metrics["wrongValues"]).toBe(0);
  expect(m.criterion.met).toBe(true);
  return printed.length;
}

describe("E34 difference engine", () => {
  it("tabulates the default quadratic correctly for 60 s", () => {
    const m = createModel();
    run(m, 60);
    expect(m.metrics["rowsPrinted"]).toBeGreaterThanOrEqual(30);
    expect(checkTable(m, 1, 2, 3)).toBeGreaterThan(0);
    expect(m.metrics["secondDifferenceColumn"]).toBe(2);
  });

  it("tabulates a negative quadratic at full crank speed, over several sheets", () => {
    const m = createModel();
    m.coefficientA = -4;
    m.coefficientB = 7;
    m.coefficientC = -15;
    m.crankSpeed = 8;
    run(m, 60);
    expect(m.sheets).toBeGreaterThanOrEqual(1);
    expect(m.metrics["rowsPrinted"]).toBeGreaterThan(SHEET_ROWS);
    checkTable(m, -4, 7, -15);
    expect(m.metrics["secondDifferenceColumn"]).toBe(-8);
  });

  it("tabulates a quadratic changed mid-run and a linear one", () => {
    const m = createModel();
    run(m, 10);
    m.coefficientA = 0;
    m.coefficientB = -3;
    m.coefficientC = 20;
    run(m, 60);
    expect(checkTable(m, 0, -3, 20)).toBeGreaterThan(5);
    expect(m.criterion.met).toBe(true);
  });
});
