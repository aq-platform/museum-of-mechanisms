import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { createModel, RADIUS_DEFAULT, TORQUE_DEFAULT } from "./model";
import type { VergeModel } from "./model";

function run(radius: number, torque: number, seconds = 60): VergeModel {
  const m = createModel(new Rng(1).stream("E02"));
  m.weightRadius = radius;
  m.driveTorque = torque;
  for (let i = 0; i < seconds * 120; i++) m.step(1 / 120);
  return m;
}

describe("E02 verge and foliot", () => {
  it("beats slower the further out the foliot weights sit", () => {
    const rates = [0.05, RADIUS_DEFAULT, 0.3].map((r) => run(r, TORQUE_DEFAULT).metrics.beatRate as number);
    expect(rates[0]).toBeGreaterThan(rates[1] as number);
    expect(rates[1]).toBeGreaterThan(rates[2] as number);
    expect(rates[2]).toBeGreaterThan(0.3);
  });
  it("beats faster with a stronger drive, and the pallets alternate at every setting", () => {
    const low = run(RADIUS_DEFAULT, 0.1);
    const high = run(RADIUS_DEFAULT, 0.4);
    expect(high.metrics.beatRate as number).toBeGreaterThan(low.metrics.beatRate as number);
    for (const m of [low, high, run(0.05, TORQUE_DEFAULT), run(0.3, TORQUE_DEFAULT), run(RADIUS_DEFAULT, TORQUE_DEFAULT)]) {
      expect(m.metrics.alternates).toBe(true);
      expect(m.metrics.ticks as number).toBeGreaterThan(30);
      expect(m.criterion.met).toBe(true);
    }
  });
  it("advances the crown wheel half a tooth per beat", () => {
    const m = run(RADIUS_DEFAULT, TORQUE_DEFAULT, 10);
    expect(m.wheelAngle).toBeCloseTo((m.ticks * Math.PI) / 13, 9);
  });
  it("keeps the criterion met after the weights are moved while running", () => {
    const m = run(RADIUS_DEFAULT, TORQUE_DEFAULT, 30);
    m.weightRadius = 0.3;
    for (let i = 0; i < 40 * 120; i++) m.step(1 / 120);
    expect(m.criterion.met).toBe(true);
  });
});
