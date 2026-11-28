// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { BAND, createModel } from "./model";
import type { GovernorModel } from "./model";

const DT = 1 / 120;
const fresh = (): GovernorModel => createModel(new Rng(42).stream("E25"));

function run(m: GovernorModel, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(DT);
}
const metric = (m: GovernorModel, key: string): number => Number(m.metrics[key]);

describe("E25 governor", () => {
  const settings: { name: string; setPoint: number; load: number }[] = [
    { name: "default", setPoint: 3, load: 40 },
    { name: "light load, slow", setPoint: 2.6, load: 20 },
    { name: "heavy load, fast", setPoint: 3.4, load: 60 },
  ];
  for (const s of settings) {
    it(`settles within 5% after a load change (${s.name})`, () => {
      const m = fresh();
      m.setPoint = s.setPoint;
      m.load = s.load;
      run(m, 20);
      expect(m.criterion.met).toBe(true);
      const ballBefore = metric(m, "ballAngle");
      const speedBefore = metric(m, "speed");
      m.heavy = true;
      run(m, 60);
      expect(metric(m, "sinceLoadChange")).toBeGreaterThan(50);
      expect(Math.abs(metric(m, "speedError"))).toBeLessThanOrEqual(BAND);
      expect(m.criterion.met).toBe(true);
      expect(metric(m, "settleTime")).toBeLessThan(30);
      // The balls fall as the engine slows under load, and the throttle opens.
      expect(metric(m, "ballAngle")).toBeLessThan(ballBefore);
      expect(metric(m, "speed")).toBeLessThan(speedBefore);
      const ballLoaded = metric(m, "ballAngle");
      m.heavy = false;
      run(m, 60);
      expect(m.criterion.met).toBe(true);
      expect(metric(m, "ballAngle")).toBeGreaterThan(ballLoaded);
    });
  }

  it("raises the balls with speed and closes the throttle", () => {
    const m = fresh();
    run(m, 10);
    const ball = metric(m, "ballAngle");
    const throttle = metric(m, "throttle");
    m.load = 20;
    run(m, 30);
    expect(metric(m, "ballAngle")).toBeGreaterThan(ball);
    expect(metric(m, "throttle")).toBeLessThan(throttle);
  });

  it("a load step moves the speed, but never past 15% on the way", () => {
    const m = fresh();
    run(m, 5);
    m.heavy = true;
    run(m, 60);
    expect(metric(m, "peakError")).toBeGreaterThan(0);
    expect(metric(m, "peakError")).toBeLessThan(0.15);
  });

  it("resets controls and state", () => {
    const m = fresh();
    m.setPoint = 3.3;
    m.heavy = true;
    run(m, 5);
    m.reset();
    expect(m.setPoint).toBe(3);
    expect(m.heavy).toBe(false);
    expect(metric(m, "sinceLoadChange")).toBe(0);
  });
});
