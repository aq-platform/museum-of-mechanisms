import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { BODIES, LENGTH_MAX, LENGTH_MIN, PERIOD_TOLERANCE, createModel } from "./model";
import type { Body } from "./model";

const DT = 1 / 120;

function run(length: number, body: Body, seconds = 60) {
  const m = createModel(new Rng(7).stream("E01"));
  m.length = length;
  m.body = body;
  for (let i = 0; i < seconds * 120; i++) m.step(DT);
  return m;
}

describe("E01 escapement model", () => {
  const settings: [number, Body][] = [
    [1, "earth"],
    [LENGTH_MIN, "earth"],
    [LENGTH_MAX, "moon"],
    [0.6, "mars"],
  ];
  for (const [length, body] of settings) {
    it(`keeps its period and one tooth per period at ${length} m on ${body}`, () => {
      const m = run(length, body);
      const x = m.metrics as Record<string, number>;
      expect(x["period"]).toBeGreaterThan(0);
      expect(Math.abs((x["period"] as number) / (x["theoreticalPeriod"] as number) - 1)).toBeLessThan(PERIOD_TOLERANCE);
      expect(x["teethPerPeriod"]).toBe(1);
      expect(m.criterion.met, m.criterion.detail).toBe(true);
    });
  }

  it("advances the wheel by the teeth counted from the beats", () => {
    const m = run(1, "earth");
    const x = m.metrics as Record<string, number>;
    expect(x["teethAdvanced"]).toBe(Math.floor((x["beats"] as number) / 2));
    expect(m.wheelAngle).toBeCloseTo(((x["beats"] as number) * 2 * Math.PI) / 60, 1);
  });

  it("is not met until a period has been measured, and after reset starts over", () => {
    const m = createModel(new Rng(7).stream("E01"));
    expect(m.criterion.met).toBe(false);
    m.body = BODIES[1] as Body;
    m.reset();
    expect(m.body).toBe("earth");
    expect(m.length).toBe(1);
  });
});
