import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { createModel } from "./model";
import type { FourBarModel, Lengths } from "./model";

const TAU = 2 * Math.PI;

function fresh(): FourBarModel {
  return createModel(new Rng(1).stream("E17"));
}

function run(m: FourBarModel, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(1 / 120);
}

function configure(m: FourBarModel, l: Lengths): void {
  // Set the longest requested link first and the shortest last, so no step passes through an impossible set.
  const order = (Object.keys(l) as (keyof Lengths)[]).sort((x, y) => l[y] - l[x]);
  for (const k of order) m.setLength(k, l[k]);
}

const num = (m: FourBarModel, key: string): number => m.metrics[key] as number;

/** Which links turn fully, from Grashof's rule alone. */
const EXPECTED: Record<string, { input: boolean; output: boolean }> = {
  crankRocker: { input: true, output: false },
  doubleCrank: { input: true, output: true },
  rockerCrank: { input: false, output: true },
  doubleRocker: { input: false, output: false },
  tripleRocker: { input: false, output: false },
};

const SETTINGS: { name: string; lengths: Lengths; cls: string; speed?: number }[] = [
  { name: "default", lengths: { d: 0.9, a: 0.3, b: 0.8, c: 0.7 }, cls: "crankRocker" },
  { name: "double crank", lengths: { d: 0.3, a: 0.7, b: 0.8, c: 0.9 }, cls: "doubleCrank", speed: 2.5 },
  { name: "rocker-crank", lengths: { d: 0.9, a: 0.7, b: 0.8, c: 0.3 }, cls: "rockerCrank" },
  { name: "double rocker", lengths: { d: 0.9, a: 0.7, b: 0.3, c: 0.8 }, cls: "doubleRocker", speed: 4 },
  { name: "triple rocker", lengths: { d: 0.9, a: 0.5, b: 0.45, c: 0.6 }, cls: "tripleRocker" },
];

describe("E17 four-bar linkage model", () => {
  for (const setting of SETTINGS) {
    it(`for ${setting.name}: class, motion, closure and trace hold over 60 simulated seconds`, () => {
      const m = fresh();
      configure(m, setting.lengths);
      if (setting.speed !== undefined) m.motorSpeed = setting.speed;
      const { d, a, b, c } = setting.lengths;
      let worst = 0;
      for (let i = 0; i < 60 * 120 + 1; i++) {
        m.step(1 / 120);
        if (i % 7 === 0) {
          // The pins really are where the link lengths put them, checked from the metrics alone.
          const k = m.metrics;
          const crank = Math.hypot(num(m, "crankPinX") + d / 2, num(m, "crankPinY"));
          const coupler = Math.hypot(num(m, "rockerPinX") - num(m, "crankPinX"), num(m, "rockerPinY") - num(m, "crankPinY"));
          const rocker = Math.hypot(num(m, "rockerPinX") - d / 2, num(m, "rockerPinY"));
          worst = Math.max(worst, Math.abs(crank - a), Math.abs(coupler - b), Math.abs(rocker - c));
          expect(k.grashofClass).toBe(setting.cls);
        }
      }
      expect(worst).toBeLessThan(1e-9);

      expect(m.metrics.grashofClass).toBe(setting.cls);
      const want = EXPECTED[setting.cls] as { input: boolean; output: boolean };
      const sorted = [d, a, b, c].sort((x, y) => x - y) as [number, number, number, number];
      expect(num(m, "shortestPlusLongest")).toBeCloseTo(sorted[0] + sorted[3], 12);
      expect(m.metrics.isGrashof).toBe(sorted[0] + sorted[3] <= sorted[1] + sorted[2]);
      // The class named by the rule matches what the moving mechanism actually does.
      expect(num(m, "inputSweep") >= TAU - 0.05).toBe(want.input);
      expect(num(m, "outputSweep") >= TAU - 0.05).toBe(want.output);
      expect(num(m, "traceCoverage")).toBe(1);
      expect(num(m, "traceLength")).toBeGreaterThan(1);
      expect(num(m, "closureError")).toBeLessThan(1e-9);
      expect(m.criterion.met).toBe(true);
    });
  }

  it("refuses lengths that cannot close, keeps running the last valid linkage, and accepts a valid set again", () => {
    const m = fresh();
    m.setLength("c", 1);
    m.setLength("d", 0.25);
    m.setLength("a", 0.25);
    expect(m.metrics.refused).toBe(false);
    run(m, 1);
    const before = { ...m.lengths };
    m.setLength("b", 0.25); // 1.0 is longer than 0.25 + 0.25 + 0.25
    expect(m.metrics.refused).toBe(true);
    expect(m.metrics.refusals).toBe(1);
    expect(m.lengths).toEqual(before);
    run(m, 10);
    expect(num(m, "closureError")).toBeLessThan(1e-9);
    expect(m.criterion.met).toBe(true);
    m.setLength("b", 0.8);
    expect(m.metrics.refused).toBe(false);
    expect(m.lengths.b).toBe(0.8);
    expect(m.metrics.refusals).toBe(1);
  });

  it("reports a Grashof margin that is positive exactly when the rule holds", () => {
    const m = fresh();
    expect(num(m, "lengthMargin")).toBeGreaterThan(0);
    configure(m, { d: 0.9, a: 0.5, b: 0.45, c: 0.6 });
    expect(num(m, "lengthMargin")).toBeLessThan(0);
    expect(m.metrics.isGrashof).toBe(false);
  });

  it("returns to the start, lengths and requests included", () => {
    const m = fresh();
    const start = JSON.stringify(m.metrics);
    configure(m, { d: 0.3, a: 0.7, b: 0.8, c: 0.9 });
    m.setLength("b", 0.25);
    run(m, 3);
    m.reset();
    expect(JSON.stringify(m.metrics)).toBe(start);
    expect(m.requested).toEqual(m.lengths);
  });
});
