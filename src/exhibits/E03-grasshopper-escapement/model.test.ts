import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { createModel, DROP, GRAVITY, PITCH } from "./model";
import type { EscapementModel } from "./model";

const DT = 1 / 120;
const run = (m: EscapementModel, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(DT);
};
const fresh = (): EscapementModel => createModel(new Rng(1).stream("E03"));

const settings: ReadonlyArray<readonly [string, number, number, number]> = [
  ["default", 0.5, 0.04, 0.03],
  ["short pendulum, strong drive, low drag", 0.25, 0.08, 0.02],
  ["long pendulum, weak drive, high drag", 1, 0.02, 0.05],
];

describe("E03 grasshopper escapement", () => {
  for (const [name, length, torque, drag] of settings) {
    it(`engages and releases both pallets without sliding or free running: ${name}`, () => {
      const m = fresh();
      m.length = length;
      m.driveTorque = torque;
      m.drag = drag;
      run(m, 70);
      const x = m.metrics as Record<string, number>;
      expect(m.criterion.met, m.criterion.detail).toBe(true);
      expect(x.entryEngagements).toBeGreaterThan(15);
      expect(x.exitEngagements).toBeGreaterThan(15);
      // Every engagement but the one still holding is followed by a release.
      expect(x.entryEngagements - x.entryReleases).toBeLessThanOrEqual(1);
      expect(x.exitEngagements - x.exitReleases).toBeLessThanOrEqual(1);
      expect(x.slideEvents).toBe(0);
      expect(x.freeRunEvents).toBe(0);
      expect(x.maxRunAngle).toBeLessThanOrEqual(DROP * (1 + 1e-9));
      expect(x.minReleaseClearance).toBeGreaterThan(0);
      // One half pitch per beat; the beat follows the pendulum (the impulse shifts its period by a few percent).
      const beats = x.entryEngagements + x.exitEngagements;
      expect(x.wheelAngle).toBeGreaterThanOrEqual(beats * DROP - 1e-9);
      expect(x.wheelAngle).toBeLessThanOrEqual((beats + 1) * DROP + 1e-9);
      expect(x.teethAdvanced * PITCH).toBeCloseTo(x.wheelAngle, 9);
      expect(Math.abs(x.period / (2 * Math.PI * Math.sqrt(length / GRAVITY)) - 1)).toBeLessThan(0.05);
    });
  }

  it("does not claim the criterion before both pallets have worked, and restarts on reset", () => {
    const m = fresh();
    expect(m.criterion.met).toBe(false);
    run(m, 30);
    expect(m.criterion.met).toBe(true);
    m.length = 0.8;
    m.reset();
    expect(m.criterion.met).toBe(false);
    expect(m.length).toBe(0.5);
    expect(m.metrics.entryEngagements).toBe(0);
  });
});
