import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { MAX_SCALE, MIN_SCALE, PIVOT, PRESETS, createModel } from "./model";

const DT = 1 / 120;

function run(scale: number, seconds: number, path = PRESETS[0]?.path ?? []) {
  const model = createModel(new Rng(1).stream("E22"));
  model.setPath(path);
  model.setScale(scale);
  let worst = 0;
  let unmet = 0;
  const steps = Math.round(seconds * 120);
  for (let i = 0; i < steps; i++) {
    model.step(DT);
    const m = model.metrics;
    const dt = Math.hypot((m.tracerX as number) - PIVOT.x, (m.tracerZ as number) - PIVOT.y);
    const dp = Math.hypot((m.pencilX as number) - PIVOT.x, (m.pencilZ as number) - PIVOT.y);
    worst = Math.max(worst, Math.abs(dp / dt / scale - 1));
    if (!model.criterion.met) unmet++;
  }
  return { model, worst, unmet };
}

describe("E22 pantograph model", () => {
  it.each([3, MIN_SCALE, MAX_SCALE])("copies the traced drawing at %s× over 60 s", (scale) => {
    const { model, worst, unmet } = run(scale, 60);
    const m = model.metrics;
    expect(unmet).toBe(0);
    expect(worst).toBeLessThan(1e-9);
    expect(m.scale).toBeCloseTo(scale, 12);
    expect(m.linkageRatio as number).toBeCloseTo(scale, 8);
    expect(model.copies).toBeGreaterThan(3);
  });

  it("measures the copy ratio from traced lengths on a visitor path", () => {
    const wiggle = [0.1, 0.9, 0.2, 0.8, 0.5].map((x, i) => ({ x, y: 0.15 + 0.2 * i }));
    const { model } = run(4.2, 3, wiggle);
    const m = model.metrics;
    expect(m.tracerLength as number).toBeGreaterThan(0.1);
    expect((m.pencilLength as number) / (m.tracerLength as number)).toBeCloseTo(4.2, 6);
    expect(m.copyRatio as number).toBeCloseTo(4.2, 6);
  });

  it("clamps the scale to 2..5 and ignores degenerate drawings", () => {
    const model = createModel(new Rng(1).stream("E22"));
    model.setScale(9);
    expect(model.scale).toBe(MAX_SCALE);
    model.setScale(0.5);
    expect(model.scale).toBe(MIN_SCALE);
    const before = model.metrics.pathLength;
    model.setPath([{ x: 0.5, y: 0.5 }]);
    model.setPath([{ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }]);
    expect(model.metrics.pathLength).toBe(before);
  });

  it("restarts the copy when the scale changes, then reset restores the default", () => {
    const { model } = run(3, 1);
    expect(model.metrics.pencilLength as number).toBeGreaterThan(0);
    model.setScale(5);
    expect(model.metrics.tracerLength).toBe(0);
    model.reset();
    expect(model.scale).toBe(3);
  });
});
