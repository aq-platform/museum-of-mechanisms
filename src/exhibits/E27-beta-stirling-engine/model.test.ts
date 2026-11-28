import { describe, expect, it } from "vitest";
import type { Metrics } from "../../core/registry";
import { Rng } from "../../core/rng";
import { createModel, CYLINDER_HEIGHT, displacerHeight, DISPLACER_LEAD, GEOMETRY, LIMITS, pistonHeight } from "./model";
import type { StirlingModel } from "./model";

const DT = 1 / 120;
const STEPS = 120 * 60;
const HALF_DEGREE = (0.5 * Math.PI) / 180;

function fresh(): StirlingModel {
  return createModel(new Rng(1).stream("E27"));
}

/** Runs 60 simulated seconds, then checks the criterion's quantities in `metrics`. Returns the final metrics. */
function runAndCheck(m: StirlingModel): Metrics {
  for (let i = 0; i < STEPS; i++) m.step(DT);
  const x = m.metrics;
  // The displacer leads the power piston by 90°, measured from the heights the model's own cranks gave.
  expect(Math.abs((x.displacerLead as number) - Math.PI / 2)).toBeLessThan(HALF_DEGREE);
  // The pressure-volume diagram is a closed loop that encloses area, traced counter-clockwise (an engine, not a pump).
  expect(x.cycles as number).toBeGreaterThan(10);
  expect(x.loopClosure as number).toBeLessThan(1e-9);
  expect(x.loopWork as number).toBeGreaterThan(0.5);
  expect(m.criterion.met).toBe(true);
  return x;
}

/** The area of the last loop recomputed from its samples with the shoelace formula, J. */
function shoelace(m: StirlingModel): number {
  const { volume: v, pressure: p, length: n } = m.lastLoop;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += (v[i] as number) * (p[j] as number) - (v[j] as number) * (p[i] as number);
  }
  return -area / 2;
}

describe("E27 beta Stirling engine", () => {
  it("keeps the displacer 90° ahead and closes the loop at the default setting", () => {
    const m = fresh();
    const x = runAndCheck(m);
    expect(x.running).toBe(true);
    expect(x.shaftSpeed as number).toBeGreaterThan(5);
  });

  it("holds at a cool hot end under a light load", () => {
    const m = fresh();
    m.hotTemperature = LIMITS.hotTemperature.min;
    m.loadTorque = 0;
    runAndCheck(m);
  });

  it("holds at a hot end under the heaviest load, and when the setting changes mid-run", () => {
    const m = fresh();
    m.hotTemperature = LIMITS.hotTemperature.max;
    m.loadTorque = LIMITS.loadTorque.max;
    runAndCheck(m);
    m.hotTemperature = 600;
    m.loadTorque = 0.05;
    runAndCheck(m);
  });

  it("agrees with an independent area of the recorded loop and with the geometry", () => {
    const m = fresh();
    runAndCheck(m);
    expect(shoelace(m)).toBeCloseTo(m.metrics.loopWork as number, 6);
    const { volume, pressure, length } = m.lastLoop;
    expect(volume[0]).toBeCloseTo(volume[length - 1] as number, 12);
    expect(pressure[0]).toBeCloseTo(pressure[length - 1] as number, 6);
    // The recorded points reach the extremes of the swept volume.
    const lo = Math.min(...Array.from(volume.subarray(0, length)));
    const hi = Math.max(...Array.from(volume.subarray(0, length)));
    expect(lo).toBeCloseTo(m.volumeRange.min, 7);
    expect(hi).toBeCloseTo(m.volumeRange.max, 7);
  });

  it("makes more work from a bigger temperature difference", () => {
    const work = (t: number): number => {
      const m = fresh();
      m.hotTemperature = t;
      m.loadTorque = 0;
      for (let i = 0; i < 120 * 20; i++) m.step(DT);
      return m.metrics.loopWork as number;
    };
    expect(work(900)).toBeGreaterThan(work(700));
    expect(work(700)).toBeGreaterThan(work(500));
  });

  it("runs on at the weakest heat under the heaviest load, and a flick spins the flywheel faster", () => {
    const m = fresh();
    m.hotTemperature = LIMITS.hotTemperature.min;
    m.loadTorque = LIMITS.loadTorque.max;
    runAndCheck(m);
    const before = m.speed;
    m.flick();
    expect(m.speed).toBeGreaterThan(before + 10);
  });

  it("never lets the displacer touch the piston or the hot cap", () => {
    for (let k = 0; k < 3600; k++) {
      const t = (k * 2 * Math.PI) / 3600;
      expect(displacerHeight(t) - pistonHeight(t)).toBeGreaterThan(0.01);
      expect(CYLINDER_HEIGHT - displacerHeight(t) - GEOMETRY.displacerLength).toBeGreaterThan(0.004);
    }
  });

  it("reaches each extreme of its stroke one quarter turn apart", () => {
    // The displacer's crank is ahead by DISPLACER_LEAD: it is highest when the piston has a quarter turn still to go.
    const top = 2 * GEOMETRY.crankRadius + 2 * GEOMETRY.crankRadius + 0.005;
    expect(displacerHeight(Math.PI / 2)).toBeCloseTo(top, 12);
    expect(pistonHeight(Math.PI)).toBeCloseTo(2 * GEOMETRY.crankRadius, 12);
    expect(DISPLACER_LEAD).toBeCloseTo(Math.PI / 2, 12);
  });
});
