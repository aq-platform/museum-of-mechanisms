import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { createModel, DEFAULTS, LIMITS, SINUSOID_TOLERANCE } from "./model";
import type { SliderYokeModel } from "./model";

const DT = 1 / 120;
const STEPS = 120 * 60;

function fresh(): SliderYokeModel {
  return createModel(new Rng(1).stream("E20"));
}

/** Steps 60 simulated seconds and checks the criterion from `metrics` throughout; returns the final metrics. */
function run(m: SliderYokeModel, setup: (m: SliderYokeModel) => void): Record<string, unknown> {
  setup(m);
  let analysed = 0;
  let worstYoke = 0;
  for (let i = 0; i < STEPS; i++) {
    m.step(DT);
    const x = m.metrics;
    // The scotch yoke follows r cos θ exactly, every step.
    expect(x.yokeDisplacement as number).toBeCloseTo((x.crankRadius as number) * Math.cos(x.crankAngle as number), 9);
    // The slider is the same curve bent by the rod: never above the yoke, and equal only at the dead centres.
    expect(x.sliderDisplacement as number).toBeLessThanOrEqual((x.yokeDisplacement as number) + 1e-12);
    if ((x.analysedSamples as number) > 0) {
      analysed++;
      worstYoke = Math.max(worstYoke, x.yokeDeviation as number);
      expect(m.criterion.met).toBe(true);
    }
  }
  // The analysis starts once the crank angles are spread enough to fit, which takes longest at the slowest speed.
  expect(analysed).toBeGreaterThan(STEPS * 0.5);
  expect(worstYoke).toBeLessThan(SINUSOID_TOLERANCE);
  return m.metrics;
}

describe("E20 slider-crank and scotch yoke", () => {
  it("keeps the yoke curve a pure sinusoid and the slider curve distorted at the default setting", () => {
    const m = fresh();
    const x = run(m, () => undefined);
    const r = DEFAULTS.crankRadius;
    const l = DEFAULTS.rodLength;
    expect(x.yokeDeviation as number).toBeLessThan(SINUSOID_TOLERANCE);
    // The slider's leftover after the best sinusoid is its second harmonic, r²/(4l) in amplitude, so r/(4l)/√2 of r in RMS.
    expect(x.sliderDeviation as number).toBeGreaterThan(0.8 * (r / (4 * l) / Math.SQRT2));
    expect(x.sliderDeviation as number).toBeLessThan(1.2 * (r / (4 * l) / Math.SQRT2));
    expect(x.analysedSamples as number).toBeGreaterThan(24);
    expect(x.plottedPoints).toBe(480);
    // 60 s at 3 rad/s is 180 rad: 57 dead centres.
    expect(m.strokes).toBeGreaterThanOrEqual(57);
  });

  it("holds at the shortest rod and the longest crank, where the slider is most distorted", () => {
    const m = fresh();
    const x = run(m, (p) => {
      p.crankRadius = LIMITS.crankRadius.max;
      p.rodLength = LIMITS.rodLength.min;
      p.crankSpeed = LIMITS.crankSpeed.max;
    });
    expect(x.sliderDeviation as number).toBeGreaterThan(0.1);
    expect(x.yokeDeviation as number).toBeLessThan(SINUSOID_TOLERANCE);
  });

  it("holds at the slowest speed with the longest rod, and after the geometry changes mid-run", () => {
    const m = fresh();
    run(m, (p) => {
      p.crankRadius = LIMITS.crankRadius.min;
      p.rodLength = LIMITS.rodLength.max;
      p.crankSpeed = LIMITS.crankSpeed.min;
    });
    m.crankRadius = 0.17;
    m.rodLength = 0.4;
    m.crankSpeed = 5;
    const x = run(m, () => undefined);
    expect(x.rodRatio).toBeCloseTo(0.4 / 0.17, 9);
    expect(x.stroke).toBeCloseTo(0.34, 9);
  });

  it("brings the slider onto a sinusoid as the rod grows, so the plotted curves part with the rod length", () => {
    const short = fresh();
    const long = fresh();
    for (const [m, l] of [
      [short, LIMITS.rodLength.min],
      [long, LIMITS.rodLength.max],
    ] as const) {
      m.rodLength = l;
      for (let i = 0; i < 2000; i++) m.step(DT);
    }
    expect(short.metrics.sliderDeviation as number).toBeGreaterThan((long.metrics.sliderDeviation as number) * 1.8);
  });

  it("reverses at each dead centre and reports the stroke of 2r", () => {
    const m = fresh();
    const before = m.strokes;
    // Half a turn at 3 rad/s takes π/3 s.
    const half = Math.round(Math.PI / DEFAULTS.crankSpeed / DT);
    for (let i = 0; i < half + 2; i++) m.step(DT);
    expect(m.strokes - before).toBeGreaterThanOrEqual(1);
    expect(m.metrics.stroke).toBeCloseTo(2 * DEFAULTS.crankRadius, 12);
  });

  it("restarts from the same phase on reset", () => {
    const m = fresh();
    const rng = new Rng(1);
    const twin = createModel(rng.stream("E20"));
    const start = JSON.stringify(twin.metrics);
    for (let i = 0; i < 500; i++) twin.step(DT);
    twin.crankRadius = 0.1;
    rng.reset();
    twin.reset();
    expect(twin.crankRadius).toBe(DEFAULTS.crankRadius);
    expect(twin.sliderCurve.length).toBe(0);
    expect(twin.criterion.met).toBe(false);
    expect(JSON.stringify(twin.metrics)).toBe(start);
    expect(JSON.stringify(m.metrics)).toBe(start);
  });
});
