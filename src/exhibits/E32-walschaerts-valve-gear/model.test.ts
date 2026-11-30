// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { CUTOFF_MAX, CUTOFF_MIN, DEFAULTS, WHEEL_RADIUS, createModel, leverFor } from "./model";
import type { ValveGearModel } from "./model";

const DT = 1 / 120;
const fresh = (seed = 42): ValveGearModel => createModel(new Rng(seed).stream("E32"));

function run(m: ValveGearModel, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(DT);
}
const metric = (m: ValveGearModel, key: string): number => Number(m.metrics[key]);

describe("E32 Walschaerts valve gear", () => {
  const settings: { name: string; cutoff: number; regulator: number; reverse: boolean }[] = [
    { name: "default", cutoff: DEFAULTS.cutoff, regulator: DEFAULTS.regulator, reverse: DEFAULTS.reverse },
    { name: "short cut-off, part regulator", cutoff: 0.2, regulator: 0.6, reverse: false },
    { name: "long cut-off, reverse", cutoff: 0.7, regulator: 0.9, reverse: true },
  ];
  for (const s of settings) {
    it(`wheels, rods and valve gear move together, in the reverser's direction (${s.name})`, () => {
      const m = fresh();
      m.cutoff = s.cutoff;
      m.regulator = s.regulator;
      m.reverse = s.reverse;
      run(m, 60);
      const sign = s.reverse ? -1 : 1;
      expect(m.criterion.met).toBe(true);
      expect(metric(m, "travelDirection")).toBe(sign);
      expect(Math.sign(metric(m, "travelSpeed"))).toBe(sign);
      expect(Math.abs(metric(m, "travelSpeed"))).toBeGreaterThan(0.3);
      // The speed on the track is the wheel's speed times its radius, and the distance run follows it.
      expect(metric(m, "travelSpeed")).toBeCloseTo(metric(m, "wheelSpeed") * WHEEL_RADIUS, 9);
      expect(Math.sign(metric(m, "travel"))).toBe(sign);
      expect(Math.abs(metric(m, "travel"))).toBeGreaterThan(5);
      // The valve gear beats four times for every turn of the wheels (two cylinders, two ends), found from the valve's own motion.
      expect(metric(m, "beatsPerTurn")).toBeGreaterThan(3.9);
      expect(metric(m, "beatsPerTurn")).toBeLessThan(4.1);
      // The reverser lever sits on the side of the link that matches the direction.
      expect(Math.sign(metric(m, "reverserLever"))).toBe(sign);
    });
  }

  it("the reverser lever reverses the direction of travel", () => {
    const m = fresh();
    run(m, 20);
    expect(metric(m, "travelDirection")).toBe(1);
    const here = metric(m, "travel");
    expect(metric(m, "reverserLever")).toBeGreaterThan(0);
    m.reverse = true;
    // The lever takes a moment to cross from one side of the link to the other, and the wheels slow, stop and turn back.
    run(m, 0.1);
    expect(metric(m, "reverserLever")).toBeGreaterThan(0);
    expect(m.criterion.met).toBe(false);
    run(m, 59.9);
    expect(metric(m, "travelDirection")).toBe(-1);
    expect(metric(m, "reverserLever")).toBeLessThan(0);
    expect(metric(m, "travelSpeed")).toBeLessThan(-0.5);
    expect(m.criterion.met).toBe(true);
    const back = metric(m, "travel");
    run(m, 10);
    expect(metric(m, "travel")).toBeLessThan(back);
    expect(back).toBeLessThan(here + 10);
    m.reverse = false;
    run(m, 60);
    expect(metric(m, "travelDirection")).toBe(1);
    expect(m.criterion.met).toBe(true);
  });

  it("cut-off is adjustable: the valve closes at the commanded fraction of the stroke and a longer cut-off drives harder", () => {
    let slower = 0;
    for (const cutoff of [CUTOFF_MIN, 0.3, 0.45, 0.6, CUTOFF_MAX]) {
      const m = fresh();
      m.cutoff = cutoff;
      run(m, 40);
      expect(Math.abs(metric(m, "measuredCutoff") - cutoff)).toBeLessThan(0.03);
      expect(metric(m, "wheelSpeed")).toBeGreaterThan(slower);
      slower = metric(m, "wheelSpeed");
    }
  });

  it("the valve closes later with the lever further from mid-gear", () => {
    expect(leverFor(CUTOFF_MIN)).toBeGreaterThan(0);
    expect(leverFor(0.3)).toBeGreaterThan(leverFor(CUTOFF_MIN));
    expect(leverFor(CUTOFF_MAX)).toBeGreaterThan(leverFor(0.3));
    expect(leverFor(CUTOFF_MAX)).toBeLessThanOrEqual(1);
  });

  it("closing the regulator slows the locomotive", () => {
    const full = fresh();
    run(full, 30);
    const shut = fresh();
    shut.regulator = 0.4;
    run(shut, 30);
    expect(metric(shut, "wheelSpeed")).toBeLessThan(metric(full, "wheelSpeed"));
    expect(metric(shut, "wheelSpeed")).toBeGreaterThan(0.2);
  });

  it("two sides stand a quarter turn apart and the valve travel stays inside its design stroke", () => {
    const m = fresh();
    let widest = 0;
    for (let i = 0; i < 20 * 120; i++) {
      m.step(DT);
      const [right, left] = m.sides;
      const gap = (((right.crank - left.crank) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      expect(gap).toBeCloseTo(Math.PI / 2, 9);
      widest = Math.max(widest, Math.abs(right.valve));
      expect(right.front).toBeGreaterThanOrEqual(0);
      expect(right.back).toBeGreaterThanOrEqual(0);
    }
    expect(widest).toBeGreaterThan(0.03);
    expect(widest).toBeLessThan(0.08);
  });

  it("resets controls and state", () => {
    const m = fresh();
    m.cutoff = 0.7;
    m.regulator = 0.5;
    m.reverse = true;
    run(m, 30);
    m.reset();
    expect(m.cutoff).toBe(DEFAULTS.cutoff);
    expect(m.regulator).toBe(DEFAULTS.regulator);
    expect(m.reverse).toBe(false);
    expect(metric(m, "travel")).toBe(0);
    expect(metric(m, "exhaustBeats")).toBe(0);
    expect(m.criterion.met).toBe(true);
  });
});
