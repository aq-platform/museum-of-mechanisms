import { describe, expect, it } from "vitest";
import {
  BARS,
  EDGE_COUNT,
  HUB_COUNT,
  JOINT_COUNT,
  JOINT_TOLERANCE,
  LINK,
  PERIOD_MAX,
  PERIOD_MIN,
  RATIO_GOAL,
  THROW_MAX,
  THROW_MIN,
  TOPOLOGY,
  createModel,
  envelopeOf,
  halfAngleOf,
  hubRadiusOf,
  jointsAt,
} from "./model";
import type { HobermanModel } from "./model";

const STEP = 1 / 120;

/** Steps for `seconds` of simulated time and returns the largest bar-length error and the lowest connected count seen. */
function run(model: HobermanModel, seconds: number): { worstGap: number; fewestConnected: number; samples: number } {
  let worstGap = 0;
  let fewestConnected = Infinity;
  let samples = 0;
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i++) {
    model.step(STEP);
    if (i % 24 === 0) {
      const metrics = model.metrics;
      worstGap = Math.max(worstGap, metrics.maxJointGap as number);
      fewestConnected = Math.min(fewestConnected, metrics.jointsConnected as number);
      samples++;
    }
  }
  return { worstGap, fewestConnected, samples };
}

describe("E24 topology", () => {
  it("is an icosidodecahedron: 30 hubs of degree 4 and 60 edges", () => {
    expect(TOPOLOGY.ends.length).toBe(EDGE_COUNT * 2);
    const degree = new Array<number>(HUB_COUNT).fill(0);
    for (const hub of TOPOLOGY.ends) degree[hub] = (degree[hub] ?? 0) + 1;
    expect(degree.every((d) => d === 4)).toBe(true);
    expect(BARS.long.length).toBe(2 * EDGE_COUNT);
    expect(BARS.short.length).toBe(4 * EDGE_COUNT);
    expect(JOINT_COUNT).toBe(HUB_COUNT + EDGE_COUNT + 4 * EDGE_COUNT);
  });
});

describe("E24 scissor kinematics", () => {
  it("closes every bar at every hub radius between folded and open", () => {
    for (const crankThrow of [THROW_MIN, 0.62, THROW_MAX]) {
      for (let a = 0; a <= 360; a += 5) {
        const r = hubRadiusOf((a * Math.PI) / 180, crankThrow);
        const j = jointsAt(r);
        for (const bar of BARS.short) {
          const d = Math.hypot(j[bar.a * 3]! - j[bar.b * 3]!, j[bar.a * 3 + 1]! - j[bar.b * 3 + 1]!, j[bar.a * 3 + 2]! - j[bar.b * 3 + 2]!);
          expect(Math.abs(d - LINK)).toBeLessThan(JOINT_TOLERANCE);
        }
        for (const bar of BARS.long) {
          const d = Math.hypot(j[bar.a * 3]! - j[bar.b * 3]!, j[bar.a * 3 + 1]! - j[bar.b * 3 + 1]!, j[bar.a * 3 + 2]! - j[bar.b * 3 + 2]!);
          expect(Math.abs(d - 2 * LINK)).toBeLessThan(JOINT_TOLERANCE);
        }
      }
    }
  });

  it("keeps the whole sphere inside the 3 m limit, hub and bar thickness included", () => {
    for (const crankThrow of [THROW_MIN, THROW_MAX]) {
      for (let a = 0; a <= 360; a += 2) {
        const j = jointsAt(hubRadiusOf((a * Math.PI) / 180, crankThrow));
        let farthest = 0;
        for (let i = 0; i < JOINT_COUNT; i++) farthest = Math.max(farthest, Math.hypot(j[i * 3]!, j[i * 3 + 1]!, j[i * 3 + 2]!));
        expect(farthest).toBeCloseTo(envelopeOf(hubRadiusOf((a * Math.PI) / 180, crankThrow)), 9);
        expect(farthest + 0.06).toBeLessThan(1.5);
      }
    }
  });

  it("opens the scissors wider as the hubs fold in", () => {
    expect(halfAngleOf(0.4)).toBeGreaterThan(halfAngleOf(1.35));
    expect(halfAngleOf(1.35)).toBeGreaterThan(0.2);
  });
});

describe("E24 run (R26)", () => {
  const settings: { name: string; apply: (m: HobermanModel) => void }[] = [
    { name: "default", apply: () => undefined },
    { name: "fast period, long throw", apply: (m) => ((m.period = PERIOD_MIN), (m.crankThrow = THROW_MAX)) },
    { name: "slow period, short throw", apply: (m) => ((m.period = PERIOD_MAX), (m.crankThrow = THROW_MIN)) },
  ];
  for (const setting of settings) {
    it(`expands at least ${RATIO_GOAL}x with every joint connected: ${setting.name}`, () => {
      const model = createModel();
      setting.apply(model);
      const before = model.metrics.envelopeRadius as number;
      const { worstGap, fewestConnected, samples } = run(model, 60);
      const metrics = model.metrics;
      expect(samples).toBeGreaterThan(100);
      expect(metrics.radiusRatio as number).toBeGreaterThanOrEqual(RATIO_GOAL);
      expect(metrics.envelopeMax as number).toBeGreaterThan(before);
      expect(metrics.envelopeMin as number).toBeLessThanOrEqual(before + 1e-12);
      expect((metrics.envelopeMax as number) / (metrics.envelopeMin as number)).toBeCloseTo(metrics.radiusRatio as number, 12);
      expect(metrics.jointCount).toBe(JOINT_COUNT);
      expect(fewestConnected).toBe(JOINT_COUNT);
      expect(worstGap).toBeLessThan(JOINT_TOLERANCE);
      expect(model.criterion.met).toBe(true);
    });
  }

  it("goes through both extremes: it contracts as well as expands", () => {
    const model = createModel();
    let rising = 0;
    let falling = 0;
    let last = model.hubRadius;
    for (let i = 0; i < 120 * 30; i++) {
      model.step(STEP);
      if (model.hubRadius > last) rising++;
      if (model.hubRadius < last) falling++;
      last = model.hubRadius;
    }
    expect(rising).toBeGreaterThan(300);
    expect(falling).toBeGreaterThan(300);
  });

  it("does not claim the criterion before the sphere has moved, and resets", () => {
    const model = createModel();
    const start = JSON.stringify(model.metrics);
    expect(model.criterion.met).toBe(false);
    run(model, 12);
    expect(model.criterion.met).toBe(true);
    model.reset();
    expect(JSON.stringify(model.metrics)).toBe(start);
  });

  it("reports a design range of at least 2.5x for every crank throw", () => {
    const model = createModel();
    for (const crankThrow of [THROW_MIN, 0.62, THROW_MAX]) {
      model.crankThrow = crankThrow;
      expect(model.metrics.rangeRatio as number).toBeGreaterThanOrEqual(RATIO_GOAL);
    }
  });
});
