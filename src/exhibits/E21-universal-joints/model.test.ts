import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { createModel, DEFAULT_BEND, MAX_BEND } from "./model";
import type { Phasing, UniversalJointModel } from "./model";

function fresh(): UniversalJointModel {
  return createModel(new Rng(1).stream("E21"));
}

function run(m: UniversalJointModel, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds * 120); i++) {
    m.step(1 / 120);
    each?.();
  }
}

const num = (m: UniversalJointModel, key: string): number => m.metrics[key] as number;

const SETTINGS: { name: string; bend: number; speed: number; phasing: Phasing }[] = [
  { name: "the default setting", bend: DEFAULT_BEND, speed: 3, phasing: "inPhase" },
  { name: "a shallow bend at high speed", bend: 0.2, speed: 11, phasing: "inPhase" },
  { name: "the largest bend at low speed", bend: MAX_BEND, speed: 0.7, phasing: "inPhase" },
];

describe("E21 universal joints model", () => {
  for (const s of SETTINGS) {
    it(`for ${s.name}: the single joint fluctuates as plotted and the correctly phased double joint cancels it (60 s)`, () => {
      const m = fresh();
      m.bend = s.bend;
      m.inputSpeed = s.speed;
      m.phasing = s.phasing;
      let lowest = Infinity;
      let highest = -Infinity;
      let worstDouble = 0;
      run(m, 60, () => {
        const single = num(m, "singleSpeedRatio");
        lowest = Math.min(lowest, single);
        highest = Math.max(highest, single);
        // The measured double joint ratio is 1 at every step, not just on average.
        worstDouble = Math.max(worstDouble, Math.abs(num(m, "doubleSpeedRatio") - 1));
        // The output speed is the ratio times the input speed.
        expect(num(m, "singleOutputSpeed")).toBeCloseTo(single * s.speed, 9);
      });
      // The plotted curve of one joint runs between cos(bend) and 1/cos(bend), within the 3° sampling of the step.
      expect(lowest).toBeCloseTo(Math.cos(s.bend), 3);
      expect(highest).toBeCloseTo(1 / Math.cos(s.bend), 2);
      expect(num(m, "predictedSingleMin")).toBeCloseTo(Math.cos(s.bend), 12);
      expect(num(m, "predictedSingleMax")).toBeCloseTo(1 / Math.cos(s.bend), 12);
      expect(num(m, "singleSpeedMin")).toBeCloseTo(lowest, 4);
      expect(num(m, "singleFluctuation")).toBeCloseTo((1 / Math.cos(s.bend) - Math.cos(s.bend)) / ((1 / Math.cos(s.bend) + Math.cos(s.bend)) / 2), 2);
      expect(worstDouble).toBeLessThan(0.005);
      expect(num(m, "doubleFluctuation")).toBeLessThan(0.005);
      expect(num(m, "singleModelError")).toBeLessThan(1e-3);
      expect(num(m, "doubleModelError")).toBeLessThan(1e-3);
      expect(m.criterion.met).toBe(true);
    });
  }

  it("keeps the average speed of a single joint equal to the input speed: only the instantaneous speed varies", () => {
    const m = fresh();
    m.bend = 0.6;
    run(m, 20);
    // After a whole number of input turns the output has turned the same number of times.
    const turns = Math.round(num(m, "revolutions"));
    const out = m.singleAngle;
    expect(Math.abs(out - m.inputTotal)).toBeLessThan(0.7);
    expect(Math.round(out / (2 * Math.PI))).toBe(turns);
  });

  it("does not cancel the fluctuation when the second yoke pair is a quarter turn out of phase", () => {
    const m = fresh();
    m.phasing = "quarterTurn";
    run(m, 60);
    expect(num(m, "doubleFluctuation")).toBeGreaterThan(num(m, "singleFluctuation"));
    expect(num(m, "doubleFluctuation")).toBeGreaterThan(0.2);
    expect(num(m, "doubleModelError")).toBeLessThan(1e-3);
    // The claim is only made for correct phasing, and the model still follows the formulas here.
    expect(m.criterion.met).toBe(true);
    m.phasing = "inPhase";
    run(m, 20);
    expect(num(m, "doubleFluctuation")).toBeLessThan(0.005);
  });

  it("gives no fluctuation when the shafts are straight", () => {
    const m = fresh();
    m.bend = 0;
    run(m, 5);
    expect(num(m, "singleFluctuation")).toBeLessThan(1e-12);
    expect(num(m, "singleOutputSpeed")).toBeCloseTo(num(m, "inputSpeed"), 12);
  });

  it("fills the plotted curve as the shaft turns and clears it when the bend changes", () => {
    const m = fresh();
    run(m, 5);
    expect(m.curve.filled.every((f) => f === 1)).toBe(true);
    const slowest = Math.min(...m.curve.single);
    expect(slowest).toBeCloseTo(Math.cos(DEFAULT_BEND), 2);
    m.bend = 0.3;
    expect(m.curve.filled.some((f) => f === 1)).toBe(false);
  });

  it("returns to the start, controls included", () => {
    const m = fresh();
    const start = JSON.stringify(m.metrics);
    m.bend = 0.7;
    m.phasing = "quarterTurn";
    m.inputSpeed = 9;
    run(m, 3);
    m.reset();
    expect(JSON.stringify(m.metrics)).toBe(start);
    expect(m.phasing).toBe("inPhase");
  });
});
