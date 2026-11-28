import { describe, expect, it } from "vitest";
import { RngStream } from "../../core/rng";
import { backdrivingEfficiency, drivingEfficiency, FRICTION, leadAngle, reduction, WHEEL_TEETH, createModel } from "./model";
import type { WormDriveModel } from "./model";

const DT = 1 / 120;
const num = (m: WormDriveModel, key: string): number => m.metrics[key] as number;
const make = (): WormDriveModel => createModel(new RngStream("E12-test", 1));

function run(m: WormDriveModel, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(DT);
}

describe("E12 worm drive", () => {
  it("reduces by wheel teeth over starts at the default setting, measured from the shaft angles", () => {
    const m = make();
    run(m, 60);
    const worm = num(m, "wormTurned");
    const wheel = num(m, "wheelTurned");
    expect(wheel).toBeGreaterThan(1);
    expect(worm / wheel).toBeCloseTo(WHEEL_TEETH / 1, 6);
    expect(num(m, "reduction")).toBe(30);
    expect(m.criterion.met).toBe(true);
  });

  it("keeps the ratio for every number of starts, changed while running", () => {
    const m = make();
    for (const starts of [4, 2, 3]) {
      m.setStarts(starts);
      run(m, 60);
      expect(num(m, "starts")).toBe(starts);
      expect(num(m, "wormTurned") / num(m, "wheelTurned")).toBeCloseTo(WHEEL_TEETH / starts, 6);
      expect(num(m, "measuredReduction")).toBeCloseTo(WHEEL_TEETH / starts, 6);
      expect(m.criterion.met).toBe(true);
    }
  });

  it("advances the wheel one tooth per turn of a one-start worm and starts teeth per turn of an N-start worm", () => {
    for (const starts of [1, 3]) {
      const m = make();
      m.setStarts(starts);
      const before = num(m, "wheelAngle");
      const wormBefore = num(m, "wormAngle");
      run(m, 20);
      const wormTurns = (num(m, "wormAngle") - wormBefore) / (2 * Math.PI);
      const teeth = Math.abs(num(m, "wheelAngle") - before) / ((2 * Math.PI) / WHEEL_TEETH);
      expect(teeth).toBeCloseTo(wormTurns * starts, 6);
    }
  });

  it("does not turn the worm when the wheel is driven, at the default and the extreme thread counts", () => {
    for (const starts of [1, 4]) {
      const m = make();
      m.setStarts(starts);
      m.drive = "wheel";
      m.inputSpeed = 20;
      const worm = num(m, "wormAngle");
      const wheel = num(m, "wheelAngle");
      run(m, 60);
      expect(num(m, "wormAngle")).toBe(worm);
      expect(num(m, "wheelAngle")).toBe(wheel);
      expect(num(m, "wormMovedByWheel")).toBe(0);
      expect(num(m, "wheelPushed")).toBeGreaterThan(0);
      expect(m.metrics.selfLocking).toBe(true);
      expect(num(m, "holdingTorque")).toBe(num(m, "inputTorque"));
      expect(m.criterion.met).toBe(true);
    }
  });

  it("transmits torque by the reduction times the efficiency", () => {
    const m = make();
    m.inputTorque = 5;
    const eta = drivingEfficiency(leadAngle(1), FRICTION);
    expect(eta).toBeGreaterThan(0.1);
    expect(eta).toBeLessThan(0.3);
    expect(num(m, "outputTorque")).toBeCloseTo(5 * 30 * eta, 9);
  });

  it("locks only below the friction angle: a steeper thread or a slipperier flank would back-drive", () => {
    expect(backdrivingEfficiency(leadAngle(4), FRICTION)).toBeLessThanOrEqual(0);
    expect(backdrivingEfficiency(leadAngle(4), 0.02)).toBeGreaterThan(0);
    expect(backdrivingEfficiency(leadAngle(1), 0.02)).toBeGreaterThan(0);
    expect(reduction(30, 3)).toBe(10);
  });

  it("resets controls and state", () => {
    const m = make();
    m.setStarts(3);
    m.drive = "wheel";
    run(m, 5);
    m.reset();
    expect(m.drive).toBe("worm");
    expect(m.starts).toBe(1);
    expect(num(m, "wormTurned")).toBe(0);
    expect(num(m, "wheelPushed")).toBe(0);
  });
});
