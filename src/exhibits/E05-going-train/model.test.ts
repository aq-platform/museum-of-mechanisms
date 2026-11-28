import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { meshCollisions } from "../../lib/parts/involute";
import { RATE_DEFAULT, RATE_MAX, RATE_MIN, START_SECONDS, TOOTH_RATIOS, WHEELS, createModel } from "./model";
import type { GoingTrainModel } from "./model";

const TAU = 2 * Math.PI;

function fresh(): GoingTrainModel {
  return createModel(new Rng(1).stream("E05"));
}

const num = (m: GoingTrainModel, key: string): number => m.metrics[key] as number;

const SETTINGS = [
  { name: "default", rate: RATE_DEFAULT },
  { name: "real time", rate: RATE_MIN },
  { name: "fastest", rate: RATE_MAX },
];

describe("E05 going train model", () => {
  for (const setting of SETTINGS) {
    it(`at ${setting.name} (${setting.rate}×) the hand ratios hold over 60 simulated seconds, measured from the moving hands`, () => {
      const m = fresh();
      m.clockRate = setting.rate;
      const s0 = num(m, "secondsAngle");
      const m0 = num(m, "minuteAngle");
      const h0 = num(m, "hourAngle");
      let lastBeats = 0;
      for (let i = 0; i < 60 * 120; i++) {
        m.step(1 / 120);
        // The ratios hold at every instant, mid-tick included, and every step of the way the model says so.
        if (i % 11 === 0) {
          expect(num(m, "secondsPerMinute")).toBeCloseTo(60, 9);
          expect(num(m, "minutesPerHour")).toBeCloseTo(12, 9);
          expect(m.criterion.met).toBe(true);
        }
        expect(m.beats).toBeGreaterThanOrEqual(lastBeats);
        lastBeats = m.beats;
      }
      const ds = num(m, "secondsAngle") - s0;
      const dm = num(m, "minuteAngle") - m0;
      const dh = num(m, "hourAngle") - h0;
      // Travel of the hands, not just their absolute angles.
      expect(ds).toBeGreaterThan(0);
      expect(ds / dm).toBeCloseTo(60, 6);
      expect(dm / dh).toBeCloseTo(12, 6);
      // One tooth of the 60-tooth escape wheel per beat, one beat per clock second.
      const clockSeconds = 60 * setting.rate;
      expect(m.beats).toBe(Math.floor(clockSeconds));
      expect(ds).toBeCloseTo((TAU / WHEELS.escape.teeth) * (m.beats + m.drop), 6);
      expect(num(m, "clockSeconds")).toBe(START_SECONDS + m.beats);
    });
  }

  it("takes the ratios from the tooth counts of the wheels", () => {
    expect(TOOTH_RATIOS.secondsPerMinute).toBe((WHEELS.centreWheel.teeth / WHEELS.thirdPinion.teeth) * (WHEELS.thirdWheel.teeth / WHEELS.fourthPinion.teeth));
    expect(TOOTH_RATIOS.secondsPerMinute).toBe(60);
    expect(TOOTH_RATIOS.minutesPerHour).toBe(12);
    const m = fresh();
    expect(m.metrics.secondsPerMinuteFromTeeth).toBe(60);
    expect(m.metrics.minutesPerHourFromTeeth).toBe(12);
    expect(m.metrics.centreWheelTeeth).toBe(96);
    expect(m.metrics.hourWheelTeeth).toBe(40);
  });

  it("turns the hour hand through 30 degrees in an hour of clock time and the minute hand through a full turn", () => {
    const m = fresh();
    m.clockRate = 60;
    const m0 = num(m, "minuteAngle");
    const h0 = num(m, "hourAngle");
    for (let i = 0; i < 60 * 120; i++) m.step(1 / 120);
    expect(num(m, "minuteAngle") - m0).toBeCloseTo(TAU, 2);
    expect(num(m, "hourAngle") - h0).toBeCloseTo(TAU / 12, 2);
  });

  it("starts at 10:09:36 with the hands where the time says", () => {
    const m = fresh();
    const frac = (angle: number): number => (angle / TAU) % 1;
    expect(frac(num(m, "secondsAngle"))).toBeCloseTo(36 / 60, 9);
    expect(frac(num(m, "minuteAngle"))).toBeCloseTo((9 * 60 + 36) / 3600, 9);
    expect(frac(num(m, "hourAngle"))).toBeCloseTo((10 * 3600 + 9 * 60 + 36) / 43200, 9);
  });

  it("does not move when no time passes, and the clock speed changes the pace only", () => {
    const m = fresh();
    m.step(0);
    expect(num(m, "secondsAngle")).toBeCloseTo((TAU * START_SECONDS) / 60, 9);
    m.clockRate = 1e6;
    expect(m.clockRate).toBe(RATE_MAX);
    m.clockRate = -5;
    expect(m.clockRate).toBe(RATE_MIN);
  });

  it("returns to the start, clock speed included", () => {
    const m = fresh();
    const start = JSON.stringify(m.metrics);
    m.clockRate = 400;
    for (let i = 0; i < 500; i++) m.step(1 / 120);
    expect(JSON.stringify(m.metrics)).not.toBe(start);
    m.reset();
    expect(JSON.stringify(m.metrics)).toBe(start);
  });

  it("meshes every pair of wheels without the teeth intersecting", () => {
    const pairs = [
      [WHEELS.fourthPinion, WHEELS.thirdWheel],
      [WHEELS.thirdPinion, WHEELS.centreWheel],
      [WHEELS.cannonPinion, WHEELS.studWheel],
      [WHEELS.studPinion, WHEELS.hourWheel],
    ] as const;
    for (const [a, b] of pairs) expect(meshCollisions(a, b)).toEqual([]);
  });
});
