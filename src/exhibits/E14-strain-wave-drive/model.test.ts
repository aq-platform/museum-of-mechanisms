import { describe, expect, it } from "vitest";
import { RngStream } from "../../core/rng";
import { createModel, FLEX_TEETH_DEFAULT, MIN_DEFLECTION, TOOTH_DIFFERENCE } from "./model";
import type { FixedMember, StrainWaveModel } from "./model";

const DT = 1 / 120;
const num = (m: StrainWaveModel, key: string): number => m.metrics[key] as number;
const make = (): StrainWaveModel => createModel(new RngStream("E14-test", 1));

function run(m: StrainWaveModel, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(DT);
}

/** Reads the criterion's quantities from the metrics only, after the model has run. */
function expectCriterion(m: StrainWaveModel, flexTeeth: number, fixed: FixedMember): void {
  const circularTeeth = flexTeeth + TOOTH_DIFFERENCE;
  const outputTeeth = fixed === "circular" ? flexTeeth : circularTeeth;
  expect(num(m, "flexTeeth")).toBe(flexTeeth);
  expect(num(m, "circularTeeth")).toBe(circularTeeth);
  expect(num(m, "toothDifference")).toBe(TOOTH_DIFFERENCE);
  // Reduction measured from the angles the model integrated, against flex teeth over the tooth difference.
  const measured = Math.abs(num(m, "inputAngle") / num(m, "outputAngle"));
  expect(measured).toBeCloseTo(outputTeeth / TOOTH_DIFFERENCE, 6);
  expect(num(m, "reduction")).toBeCloseTo(measured, 9);
  expect(num(m, "reductionError")).toBeLessThan(0.005);
  expect(num(m, "flexDeflection")).toBeGreaterThanOrEqual(MIN_DEFLECTION);
  expect(num(m, "engagedTeeth")).toBeGreaterThanOrEqual(2);
  expect(num(m, "outputSpeed") < 0).toBe(fixed === "circular");
  expect(m.criterion.met).toBe(true);
}

describe("E14 strain-wave drive", () => {
  it("reduces by flex teeth over the tooth difference at the default setting, and the flex spline visibly deforms", () => {
    const m = make();
    run(m, 60);
    expectCriterion(m, FLEX_TEETH_DEFAULT, "circular");
    expect(num(m, "reduction")).toBeCloseTo(25, 6);
    // Sixty seconds at 6 rad/s is about 57 turns of the cam, so the flex spline has gone back more than two turns.
    expect(num(m, "inputAngle")).toBeCloseTo(360, 6);
    expect(num(m, "outputAngle")).toBeCloseTo(-360 / 25, 6);
    expect(num(m, "flexDeflection")).toBeGreaterThanOrEqual(0.005);
  });

  it("holds the rule at another tooth count and speed", () => {
    const m = make();
    m.flexTeeth = 80;
    m.inputSpeed = 17;
    run(m, 70);
    expectCriterion(m, 80, "circular");
    expect(num(m, "reduction")).toBeCloseTo(40, 6);
    expect(num(m, "outputSpeed")).toBeCloseTo(-17 / 40, 6);
    expect(num(m, "flexDeflection")).toBeCloseTo(0.6 / 80, 4);
  });

  it("holds the rule with the flex spline held and the circular spline as the output", () => {
    const m = make();
    m.flexTeeth = 44;
    m.fixed = "flex";
    run(m, 60);
    expectCriterion(m, 44, "flex");
    expect(num(m, "reduction")).toBeCloseTo(23, 6);
    expect(m.flexAngle).toBe(0);
  });

  it("keeps a few teeth in mesh and never turns the flex spline faster than the cam", () => {
    const m = make();
    run(m, 5);
    const engaged = num(m, "engagedTeeth");
    expect(engaged).toBeGreaterThan(8);
    expect(engaged).toBeLessThan(m.flexTeeth / 2);
    expect(Math.abs(num(m, "outputSpeed"))).toBeLessThan(num(m, "inputSpeed"));
  });

  it("clamps its controls and resets them", () => {
    const m = make();
    m.flexTeeth = 7;
    expect(m.flexTeeth).toBe(40);
    m.flexTeeth = 151;
    expect(m.flexTeeth).toBe(100);
    m.inputSpeed = 99;
    m.fixed = "flex";
    run(m, 3);
    m.reset();
    expect(m.flexTeeth).toBe(FLEX_TEETH_DEFAULT);
    expect(m.fixed).toBe("circular");
    expect(m.inputAngle).toBe(0);
    expect(num(m, "inputSpeed")).toBe(6);
  });
});
