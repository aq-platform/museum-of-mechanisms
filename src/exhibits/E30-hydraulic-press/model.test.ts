import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { createModel, DEFAULTS, LIMITS } from "./model";
import type { PressModel } from "./model";

const DT = 1 / 120;
const STEPS = 120 * 60;

function fresh(): PressModel {
  return createModel(new Rng(1).stream("E30"));
}

/** Steps for 60 simulated seconds, checking the criterion from `metrics` at every step. */
function run(m: PressModel, setup: (m: PressModel) => void): void {
  setup(m);
  let pumped = false;
  for (let i = 0; i < STEPS; i++) {
    m.step(DT);
    const x = m.metrics;
    const ratio = x.areaRatio as number;
    expect(Math.abs((x.forceRatio as number) / ratio - 1)).toBeLessThan(1e-9);
    if ((x.outputTravel as number) > 0) {
      pumped = true;
      expect(Math.abs((x.displacementRatio as number) / ratio - 1)).toBeLessThan(1e-6);
    }
    expect(m.criterion.met).toBe(true);
  }
  expect(pumped).toBe(true);
}

describe("E30 hydraulic press", () => {
  it("multiplies force by the area ratio and divides travel by it at the default setting", () => {
    const m = fresh();
    run(m, () => undefined);
    const x = m.metrics;
    expect(x.areaRatio).toBeCloseTo((DEFAULTS.largeRadius / DEFAULTS.smallRadius) ** 2, 9);
    expect(x.outputForce).toBeCloseTo((x.inputForce as number) * (x.areaRatio as number), 6);
    expect(m.strokes).toBeGreaterThan(10);
  });

  it("holds at a large area ratio", () => {
    run(fresh(), (m) => {
      m.smallRadius = LIMITS.smallRadius.min;
      m.largeRadius = LIMITS.largeRadius.max;
      m.loadMass = 1000;
    });
  });

  it("holds at a small area ratio and after the areas change mid-run", () => {
    const m = fresh();
    run(m, (p) => {
      p.smallRadius = 0.03;
      p.largeRadius = 0.04;
      p.loadMass = 0;
    });
    m.largeRadius = 0.07;
    for (let i = 0; i < STEPS; i++) {
      m.step(DT);
      expect(m.criterion.met).toBe(true);
    }
    expect(m.metrics.areaRatio).toBeCloseTo((0.07 / 0.03) ** 2, 9);
  });

  it("cannot lift a load heavier than the output force", () => {
    const m = fresh();
    m.loadMass = 2000;
    m.inputForce = LIMITS.inputForce.min;
    m.smallRadius = 0.03;
    m.largeRadius = 0.04;
    for (let i = 0; i < STEPS; i++) m.step(DT);
    expect(m.metrics.lifting).toBe(false);
    expect(m.platenHeight).toBe(0);
  });

  it("releases the platen at the top of its travel and lowers it", () => {
    const m = fresh();
    m.loadMass = 0;
    let peak = 0;
    let released = false;
    for (let i = 0; i < STEPS; i++) {
      m.step(DT);
      peak = Math.max(peak, m.platenHeight);
      released ||= m.releasing;
    }
    expect(peak).toBeGreaterThan(0.2);
    expect(released).toBe(true);
  });
});
