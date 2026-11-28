import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { CRANK, GEAR_RATIO, IMMERSION, TILT, DEG, WATER } from "./geometry";
import { createModel } from "./model";
import type { ScrewModel } from "./model";
import { RESTING } from "./water";

const DT = 1 / 120;

function make(settings: { tilt?: number; immersion?: number; crank?: number } = {}): ScrewModel {
  const m = createModel(new Rng(7).stream("E29"));
  if (settings.tilt !== undefined) m.tilt = settings.tilt;
  if (settings.immersion !== undefined) m.immersion = settings.immersion;
  if (settings.crank !== undefined) m.crankSpeed = settings.crank;
  return m;
}

function run(m: ScrewModel, seconds: number): void {
  const steps = Math.round(seconds * 120);
  for (let i = 0; i < steps; i++) m.step(DT);
}

const num = (m: ScrewModel, key: string): number => m.metrics[key] as number;

/** Least-squares line y = a + b x, and the share of the variance it explains. */
function fit(xs: number[], ys: number[]): { slope: number; intercept: number; r2: number } {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += ((xs[i] as number) - mx) ** 2;
    sxy += ((xs[i] as number) - mx) * ((ys[i] as number) - my);
    syy += ((ys[i] as number) - my) ** 2;
  }
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, r2: (sxy * sxy) / (sxx * syy) };
}

const CRANKS = [1, 2, 3, 4, 5, 6];
const SETTINGS = [
  { name: "the default setting", settings: {} },
  { name: "a steep tilt with the foot barely wet", settings: { tilt: 33 * DEG, immersion: 0.45 } },
  { name: "a shallow tilt with the foot deep", settings: { tilt: 24 * DEG, immersion: 0.75 } },
];

describe("E29 flow against rotation speed (run through the model)", () => {
  for (const { name, settings } of SETTINGS) {
    it(`is linear for ${name}`, () => {
      const speeds: number[] = [];
      const flows: number[] = [];
      for (const crank of CRANKS) {
        const m = make({ ...settings, crank });
        run(m, 30);
        const before = num(m, "liftedVolume");
        run(m, 30);
        // Water lifted in the second half of a 60 s run, as measured at the top of the screw.
        flows.push((num(m, "liftedVolume") - before) / 30);
        speeds.push(num(m, "rotationSpeed"));
        expect(num(m, "lostVolume")).toBe(0);
        expect(m.criterion.met, m.criterion.detail).toBe(true);
        // The windowed flow rate in the metrics agrees with the water that really crossed the top.
        expect(num(m, "flowRate")).toBeGreaterThan(flows[flows.length - 1]! * 0.75);
        expect(num(m, "flowRate")).toBeLessThan(flows[flows.length - 1]! * 1.25);
      }
      const { r2, slope, intercept } = fit(speeds, flows);
      expect(r2).toBeGreaterThanOrEqual(0.98);
      expect(slope).toBeGreaterThan(0);
      // Nothing flows when the screw does not turn.
      expect(Math.abs(intercept)).toBeLessThan(0.1 * slope * speeds[speeds.length - 1]!);
    });
  }

  it("lifts a larger pocket when the screw is shallower and deeper in the water", () => {
    const gentle = make({ tilt: 24 * DEG, immersion: 0.75 });
    const steep = make({ tilt: 34 * DEG, immersion: 0.3 });
    expect(num(gentle, "pocketVolume")).toBeGreaterThan(num(steep, "pocketVolume") * 3);
  });

  it("measures its flow from the water that spilled, not from the speed", () => {
    const m = make();
    expect(num(m, "flowRate")).toBe(0);
    expect(m.criterion.met).toBe(false);
    run(m, 1);
    // Nothing has reached the top yet, whatever the crank does.
    expect(num(m, "liftedVolume")).toBe(0);
    expect(num(m, "flowRate")).toBe(0);
  });
});

describe("E29 mechanism", () => {
  it("turns the screw faster than the crank by the gear ratio", () => {
    const m = make({ crank: 2 });
    const start = m.angle;
    run(m, 10);
    expect(m.angle - start).toBeCloseTo(2 * GEAR_RATIO * 10, 6);
    expect(num(m, "rotationSpeed")).toBeCloseTo(4, 9);
    expect(m.crankAngle).toBeCloseTo(-m.angle / GEAR_RATIO, 9);
  });

  it("raises the water by the length of the screw times the sine of the tilt", () => {
    const m = make({ tilt: 30 * DEG });
    expect(num(m, "liftHeight")).toBeCloseTo(1.25 * 0.5, 6);
  });

  it("keeps every drop of water: lower tank + upper tank + in transit = the start", () => {
    const m = make({ crank: 6 });
    run(m, 20);
    const inTank = m.lowerTank.count + m.upperTank.count;
    const flying = [...m.water.state].filter((s) => s !== RESTING).length;
    expect(inTank + flying).toBe(WATER.count);
    expect(m.water.lost).toBe(0);
  });

  it("clamps the controls to their ranges", () => {
    const m = make();
    m.crankSpeed = 100;
    m.tilt = 1;
    m.immersion = -1;
    expect(m.crankSpeed).toBe(CRANK.max);
    expect(m.tilt).toBe(TILT.max);
    expect(m.immersion).toBe(IMMERSION.min);
  });

  it("returns to its start on reset", () => {
    const rng = new Rng(3);
    const m = createModel(rng.stream("E29"));
    const start = JSON.stringify(m.metrics);
    m.crankSpeed = 5;
    m.tilt = 30 * DEG;
    run(m, 20);
    rng.reset();
    m.reset();
    expect(JSON.stringify(m.metrics)).toBe(start);
    expect(m.lowerTank.count).toBe(WATER.count);
  });
});
