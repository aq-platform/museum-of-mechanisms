import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { meshCollisions } from "../../lib/parts/involute";
import { AMPLITUDE_MAX, AMPLITUDE_MIN, BALANCE_HZ, CAGE_GEAR_TEETH, CAGE_PERIOD, ESCAPE_TEETH, FIXED_TEETH, ESCAPE_MODULE, LIFT_MAX, LIFT_MIN, PINION_TEETH, THIRD_TEETH, TRAIN_MODULE, createModel } from "./model";
import type { TourbillonModel } from "./model";

const TAU = 2 * Math.PI;
const STEP = 1 / 120;

function fresh(): TourbillonModel {
  return createModel(new Rng(1).stream("E07"));
}

const num = (m: TourbillonModel, key: string): number => m.metrics[key] as number;

const SETTINGS: { name: string; amplitude: number; lift: number }[] = [
  { name: "default", amplitude: 4.5, lift: 0.87 },
  { name: "smallest swing, longest lift", amplitude: AMPLITUDE_MIN, lift: LIFT_MAX },
  { name: "largest swing, shortest lift", amplitude: AMPLITUDE_MAX, lift: LIFT_MIN },
];

describe("E07 tourbillon model", () => {
  for (const setting of SETTINGS) {
    it(`for ${setting.name}: the cage turns once in 60 s while the balance oscillates, over 130 simulated seconds`, () => {
      const m = fresh();
      m.amplitudeTarget = setting.amplitude;
      m.lift = setting.lift;
      let crossings = 0;
      let before = m.balanceAngle;
      let peak = 0;
      let previousCage = 0;
      let turnsSeen = 0;
      const turnTimes: number[] = [];
      for (let i = 1; i <= 130 * 120; i++) {
        m.step(STEP);
        if (before < 0 && m.balanceAngle >= 0) crossings++;
        before = m.balanceAngle;
        if (i > 20 * 120) peak = Math.max(peak, Math.abs(m.balanceAngle));
        // The cage only ever advances.
        expect(m.cageAngle).toBeGreaterThanOrEqual(previousCage);
        previousCage = m.cageAngle;
        if (m.cageTurns > turnsSeen) {
          turnsSeen = m.cageTurns;
          turnTimes.push(i * STEP);
        }
        if (i === 60 * 120) {
          // After one simulated minute the first turn is done and the criterion holds.
          expect(m.cageTurns).toBe(1);
          expect(num(m, "cagePeriod")).toBeGreaterThan(CAGE_PERIOD * 0.99);
          expect(num(m, "cagePeriod")).toBeLessThan(CAGE_PERIOD * 1.01);
          expect(m.criterion.met).toBe(true);
        }
      }
      // Exactly two turns in two minutes, and each later turn lasts 60 s.
      expect(m.cageTurns).toBe(2);
      expect(turnTimes).toHaveLength(2);
      expect((turnTimes[1] ?? 0) - (turnTimes[0] ?? 0)).toBeCloseTo(CAGE_PERIOD, 1);
      expect(num(m, "cagePeriod")).toBeCloseTo(CAGE_PERIOD, 3);
      expect(num(m, "cageRate")).toBeCloseTo(TAU / CAGE_PERIOD, 4);
      expect(m.cageAngle).toBeGreaterThan(TAU * 2 + (TAU * 10) / CAGE_PERIOD - 0.1);
      // 130 s is two turns and 10 s more.
      expect(m.cageAngle).toBeLessThan(TAU * 2 + (TAU * 10) / CAGE_PERIOD + 0.1);
      // The balance really swung: 2.5 full oscillations a second, with the swing the control asked for.
      expect(crossings).toBeGreaterThanOrEqual(Math.floor(130 * BALANCE_HZ) - 1);
      expect(crossings).toBeLessThanOrEqual(Math.ceil(130 * BALANCE_HZ));
      expect(num(m, "balanceFrequency")).toBeCloseTo(BALANCE_HZ, 2);
      expect(num(m, "balanceCycles")).toBe(crossings);
      expect(peak).toBeGreaterThan(setting.amplitude * 0.98);
      expect(peak).toBeLessThan(setting.amplitude * 1.001);
      expect(m.metrics.balanceAmplitude).toBeCloseTo(setting.amplitude, 3);
      expect(m.criterion.met).toBe(true);
    });
  }

  it("lets the cage turn only as the escapement releases the wheel, one half tooth for each beat", () => {
    const m = fresh();
    for (let i = 0; i < 20 * 120; i++) m.step(STEP);
    expect(Math.abs(m.beats - 20 * BALANCE_HZ * 2)).toBeLessThanOrEqual(1);
    const ratio = FIXED_TEETH / PINION_TEETH;
    expect(num(m, "trainRatio")).toBe(ratio);
    const halfTooth = Math.PI / ESCAPE_TEETH;
    // Escape angle is a whole number of half teeth plus the part of the current step.
    expect(m.escapeAngle).toBeGreaterThanOrEqual(m.beats * halfTooth);
    expect(m.escapeAngle).toBeLessThanOrEqual((m.beats + 1) * halfTooth);
    expect(m.cageAngle).toBeCloseTo(m.escapeAngle / ratio, 12);
    // The wheel rests between impulses: over one second it moves on only a fraction of the time, and never backwards.
    const a = fresh();
    for (let i = 0; i < 120; i++) a.step(STEP);
    let moving = 0;
    let previous = a.escapeAngle;
    for (let i = 0; i < 120; i++) {
      a.step(STEP);
      expect(a.escapeAngle).toBeGreaterThanOrEqual(previous);
      if (a.escapeAngle > previous) moving++;
      previous = a.escapeAngle;
    }
    expect(moving).toBeGreaterThan(0);
    expect(moving).toBeLessThan(60);
  });

  it("swings the lever between its two pallets, one side for each beat", () => {
    const m = fresh();
    let min = 0;
    let max = 0;
    for (let i = 0; i < 10 * 120; i++) {
      m.step(STEP);
      min = Math.min(min, m.forkAngle);
      max = Math.max(max, m.forkAngle);
      expect(Math.abs(m.forkAngle)).toBeLessThanOrEqual(0.15 + 1e-12);
    }
    expect(max).toBeCloseTo(0.15, 6);
    expect(min).toBeCloseTo(-0.15, 6);
  });

  it("has gear teeth that mesh without touching: the escape pinion on the stationary wheel and the third wheel on the cage gear", () => {
    const fine = (teeth: number): { teeth: number; module: number } => ({ teeth, module: ESCAPE_MODULE });
    const coarse = (teeth: number): { teeth: number; module: number } => ({ teeth, module: TRAIN_MODULE });
    expect(meshCollisions(fine(FIXED_TEETH), fine(PINION_TEETH), 360)).toEqual([]);
    expect(meshCollisions(coarse(CAGE_GEAR_TEETH), coarse(THIRD_TEETH), 360)).toEqual([]);
  });

  it("returns to the start, controls included", () => {
    const m = fresh();
    const start = JSON.stringify(m.metrics);
    m.amplitudeTarget = AMPLITUDE_MAX;
    m.lift = LIFT_MIN;
    for (let i = 0; i < 70 * 120; i++) m.step(STEP);
    m.reset();
    expect(JSON.stringify(m.metrics)).toBe(start);
    expect(m.amplitudeTarget).toBe(4.5);
    expect(m.lift).toBe(0.87);
  });
});
