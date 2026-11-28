import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { meshCollisions } from "../../lib/parts";
import { shaftClearance } from "./geometry";
import { FOCUS_DEFAULT, RATIO_TOLERANCE, YEAR_DEFAULT, YEAR_MAX, YEAR_MIN, createModel } from "./model";
import type { OrreryModel } from "./model";
import { MODULE, PLANET_IDS, TRAINS, realRatio, trainRatio } from "./train";
import type { PlanetId } from "./train";

const DT = 1 / 120;

function make(): OrreryModel {
  return createModel(new Rng(7).stream("E08"));
}

function run(m: OrreryModel, seconds: number): void {
  for (let i = 0; i < seconds * 120; i++) m.step(DT);
}

function metric(m: OrreryModel, key: string): number {
  return (m.metrics as Record<string, number>)[key] as number;
}

/** Runs the model for a minute of simulated time and checks every planet's measured period ratio against the real one. */
function expectWithinOnePercent(m: OrreryModel): void {
  run(m, 60);
  for (const train of TRAINS) {
    const measured = metric(m, `${train.id}PeriodRatio`);
    expect(measured, train.id).toBeGreaterThan(0);
    expect(Math.abs(measured / realRatio(train) - 1), train.id).toBeLessThan(RATIO_TOLERANCE);
    expect(metric(m, `${train.id}RatioError`)).toBeLessThan(RATIO_TOLERANCE);
  }
  expect(metric(m, "worstRatioError")).toBeLessThan(RATIO_TOLERANCE);
  expect(m.criterion.met, m.criterion.detail).toBe(true);
}

describe("E08 geared orrery model", () => {
  it("keeps every period ratio within 1% of the real one at the default setting", () => {
    expectWithinOnePercent(make());
  });

  it("keeps them at the fastest year, run backwards, reading Saturn", () => {
    const m = make();
    m.yearSeconds = YEAR_MIN;
    m.reversed = true;
    m.focus = "saturn";
    expectWithinOnePercent(m);
    expect(metric(m, "focusPeriodRatio")).toBeCloseTo(metric(m, "saturnPeriodRatio"), 12);
    expect(m.tubeAngles.every((a) => a < 0)).toBe(true);
  });

  it("keeps them at the slowest year, reading Mercury", () => {
    const m = make();
    m.yearSeconds = YEAR_MAX;
    m.focus = "mercury";
    run(m, 60);
    expect(metric(m, "earthTurns")).toBeCloseTo(60 / YEAR_MAX, 6);
    // Under two Earth years have turned, still enough: the ratio is the angle travelled by Earth over the planet's.
    for (const train of TRAINS) expect(Math.abs(metric(m, `${train.id}PeriodRatio`) / realRatio(train) - 1)).toBeLessThan(RATIO_TOLERANCE);
    expect(metric(m, "focusPeriod")).toBeCloseTo(metric(m, "mercuryPeriodRatio") * YEAR_MAX, 9);
    expect(m.criterion.met, m.criterion.detail).toBe(true);
  });

  it("measures the ratios from the gears' angles, not from the tooth counts", () => {
    const m = make();
    run(m, 30);
    for (const [i, train] of TRAINS.entries()) {
      expect(metric(m, `${train.id}PeriodRatio`)).toBeCloseTo(1 / trainRatio(train), 9);
      expect(Math.abs(m.tubeAngles[i] as number)).toBeCloseTo(Math.abs(m.earthAngle) * trainRatio(train), 9);
    }
  });

  it("turns every planet the same way as Earth", () => {
    const m = make();
    run(m, 5);
    expect(m.earthAngle).toBeGreaterThan(0);
    expect(m.tubeAngles.every((a) => a > 0)).toBe(true);
    expect(m.counterAngles.every((a) => a < 0)).toBe(true);
  });

  it("is not met before a whole year has been measured, and starts over on reset", () => {
    const m = make();
    expect(m.criterion.met).toBe(false);
    run(m, YEAR_DEFAULT / 2);
    expect(m.criterion.met).toBe(false);
    m.yearSeconds = 20;
    m.reversed = true;
    m.focus = "venus";
    run(m, 30);
    m.reset();
    expect(m.yearSeconds).toBe(YEAR_DEFAULT);
    expect(m.reversed).toBe(false);
    expect(m.focus).toBe(FOCUS_DEFAULT);
    expect(m.earthAngle).toBe(0);
    expect(m.tubeAngles.every((a) => a === 0)).toBe(true);
    expect(m.criterion.met).toBe(false);
  });

  it("clamps the year to its range", () => {
    const m = make();
    m.yearSeconds = 1000;
    expect(m.yearSeconds).toBe(YEAR_MAX);
    m.yearSeconds = 0;
    expect(m.yearSeconds).toBe(YEAR_MIN);
  });
});

describe("E08 gear train", () => {
  it("has the tooth counts of each compound pair add up the same, so both meshes share one centre distance", () => {
    for (const t of TRAINS) expect(t.a + t.b, t.id).toBe(t.c + t.e);
  });

  it("covers Mercury to Saturn without Earth", () => {
    expect(TRAINS.map((t) => t.id)).toEqual([...PLANET_IDS] as PlanetId[]);
  });

  it("meshes every gear pair without the teeth overlapping", () => {
    for (const t of TRAINS) {
      expect(meshCollisions({ teeth: t.a, module: MODULE }, { teeth: t.b, module: MODULE }, 90), `${t.id} a-b`).toEqual([]);
      expect(meshCollisions({ teeth: t.c, module: MODULE }, { teeth: t.e, module: MODULE }, 90), `${t.id} c-e`).toEqual([]);
    }
  });

  it("keeps the counter shafts clear of the gears they pass", () => {
    expect(shaftClearance()).toBeGreaterThan(0.01);
  });
});
