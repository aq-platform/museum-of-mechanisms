import { describe, expect, it } from "vitest";
import { RngStream } from "../../core/rng";
import { BELT_LENGTH, CENTRE_DISTANCE, createModel, openBeltLength, RATIO_MAX, RATIO_MIN } from "./model";
import type { BeltCvtModel } from "./model";

const DT = 1 / 120;
const num = (m: BeltCvtModel, key: string): number => m.metrics[key] as number;

function run(m: BeltCvtModel, seconds: number): { minRatio: number; maxRatio: number; worstError: number; worstStep: number } {
  let minRatio = Infinity;
  let maxRatio = -Infinity;
  let worstError = 0;
  let worstStep = 0;
  let last = m.ratio;
  for (let i = 0; i < Math.round(seconds * 120); i++) {
    m.step(DT);
    minRatio = Math.min(minRatio, m.ratio);
    maxRatio = Math.max(maxRatio, m.ratio);
    // Belt length measured from the radii in the metrics, not from the model's own error figure.
    const length = openBeltLength(num(m, "driveRadius"), num(m, "drivenRadius"));
    worstError = Math.max(worstError, Math.abs(length - BELT_LENGTH) / BELT_LENGTH);
    worstStep = Math.max(worstStep, Math.abs(m.ratio - last));
    last = m.ratio;
  }
  return { minRatio, maxRatio, worstError, worstStep };
}

const make = (): BeltCvtModel => createModel(new RngStream("E16-test", 1));

describe("E16 belt CVT", () => {
  it("sweeps the ratio from 0.5 to 2 continuously at the default setting while the belt keeps its length", () => {
    const m = make();
    const r = run(m, 60);
    expect(r.minRatio).toBeLessThan(RATIO_MIN + 0.01);
    expect(r.maxRatio).toBeGreaterThan(RATIO_MAX - 0.01);
    expect(r.minRatio).toBeGreaterThanOrEqual(RATIO_MIN - 1e-9);
    expect(r.maxRatio).toBeLessThanOrEqual(RATIO_MAX + 1e-9);
    expect(r.worstStep).toBeLessThan(0.02);
    expect(r.worstError).toBeLessThan(0.005);
    expect(m.criterion.met).toBe(true);
  });

  it("holds the ratio and the belt length at the lowest manual setting", () => {
    const m = make();
    m.sweep = false;
    m.targetRatio = RATIO_MIN;
    const r = run(m, 60);
    expect(m.ratio).toBeCloseTo(RATIO_MIN, 6);
    expect(num(m, "outputSpeed") / num(m, "inputSpeed")).toBeCloseTo(RATIO_MIN, 6);
    expect(num(m, "driveRadius") / num(m, "drivenRadius")).toBeCloseTo(RATIO_MIN, 6);
    expect(r.worstError).toBeLessThan(0.005);
    expect(m.criterion.met).toBe(true);
  });

  it("holds the ratio and the belt length at the highest manual setting, with the input speed changed", () => {
    const m = make();
    m.sweep = false;
    m.targetRatio = RATIO_MAX;
    m.inputSpeed = 10;
    const r = run(m, 60);
    expect(m.ratio).toBeCloseTo(RATIO_MAX, 6);
    expect(num(m, "outputSpeed")).toBeCloseTo(20, 6);
    expect(num(m, "driveRadius") + num(m, "drivenRadius")).toBeLessThan(CENTRE_DISTANCE);
    expect(r.worstError).toBeLessThan(0.005);
    expect(num(m, "maxBeltLengthError")).toBeLessThan(0.005);
    expect(m.criterion.met).toBe(true);
  });

  it("moves between settings without a jump and clamps targets to the range", () => {
    const m = make();
    m.sweep = false;
    m.targetRatio = 9;
    const r = run(m, 20);
    expect(m.ratio).toBeCloseTo(RATIO_MAX, 6);
    expect(r.worstStep).toBeLessThan(0.02);
    m.targetRatio = 0.01;
    run(m, 20);
    expect(m.ratio).toBeCloseTo(RATIO_MIN, 6);
  });

  it("resets controls and state", () => {
    const m = make();
    m.sweep = false;
    m.targetRatio = 2;
    run(m, 10);
    m.reset();
    expect(m.sweep).toBe(true);
    expect(m.ratio).toBe(1);
    expect(num(m, "maxRatio")).toBe(1);
  });
});
