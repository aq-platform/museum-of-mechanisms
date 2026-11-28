// @vitest-environment node
import { describe, expect, it } from "vitest";
import { RngStream } from "../../core/rng";
import { ENGAGE, PITCH, createModel } from "./model";

const DT = 1 / 120;
const SETTINGS = [
  { speed: 2, reversed: false },
  { speed: 12, reversed: false },
  { speed: 0.5, reversed: true },
];

describe("E13 Geneva drive", () => {
  for (const setting of SETTINGS) {
    it(`advances 60° per input turn and locks in dwell at ${setting.speed} rad/s${setting.reversed ? " reversed" : ""}`, () => {
      const m = createModel(new RngStream("E13", 7));
      m.speed = setting.speed;
      m.reversed = setting.reversed;
      let maxStep = 0;
      for (let i = 0; i < 60 * 120 + 120; i++) {
        const before = m.wheelAngle;
        const wasEngaged = m.engaged;
        m.step(DT);
        if (!wasEngaged && !m.engaged) {
          expect(m.wheelAngle).toBe(before);
          expect(m.metrics.locked).toBe(true);
        }
        maxStep = Math.max(maxStep, Math.abs(m.wheelAngle - before));
        expect(m.criterion.met, m.criterion.detail).toBe(true);
      }
      const metrics = m.metrics;
      expect(metrics.completedTurns).toBeGreaterThanOrEqual(4);
      expect(metrics.lastTurnAdvance as number).toBeCloseTo(PITCH, 9);
      expect(metrics.lastTurnAdvance as number).toBeCloseTo(Math.PI / 3, 9);
      expect(metrics.maxDwellDrift as number).toBeLessThan(1e-9);
      // Over the whole run the wheel advanced one slot per input turn, give or take the partial first and last turns.
      const slots = Math.abs(metrics.outputAngle as number) / PITCH;
      expect(Math.abs(slots - Math.abs(metrics.inputTurns as number))).toBeLessThan(1.5);
      expect(maxStep).toBeGreaterThan(0);
    });
  }

  it("engages for 120° of crank travel in each turn", () => {
    const m = createModel(new RngStream("E13", 3));
    m.speed = 1;
    let engagedSteps = 0;
    const steps = Math.round((2 * Math.PI) / DT) * 3;
    for (let i = 0; i < steps; i++) {
      m.step(DT);
      if (m.engaged) engagedSteps++;
    }
    const fraction = engagedSteps / steps;
    expect(fraction).toBeCloseTo((2 * ENGAGE) / (2 * Math.PI), 1);
  });

  it("reset restores the start state and controls", () => {
    const m = createModel(new RngStream("E13", 1));
    m.speed = 9;
    m.reversed = true;
    for (let i = 0; i < 500; i++) m.step(DT);
    m.reset();
    expect(m.speed).toBe(2);
    expect(m.reversed).toBe(false);
    expect(m.metrics.completedTurns).toBe(0);
  });
});
