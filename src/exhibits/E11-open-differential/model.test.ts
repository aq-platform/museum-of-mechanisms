import { describe, expect, it } from "vitest";
import { RngStream } from "../../core/rng";
import { CARRIER_SPEED_MAX, createModel, HELD_TOLERANCE, MEAN_TOLERANCE } from "./model";
import type { DifferentialModel } from "./model";

const DT = 1 / 120;
const num = (m: DifferentialModel, key: string): number => m.metrics[key] as number;
const make = (): DifferentialModel => createModel(new RngStream("E11-test", 1));

interface Run {
  worstMean: number;
  /** Largest |free wheel speed - 2 x cage speed| over steps where exactly one wheel was held and the cage was turning. */
  worstHeld: number;
  heldSamples: number;
}

/** Steps the model and measures the criterion from the metrics, not from the model's own error figure. */
function run(m: DifferentialModel, seconds: number): Run {
  const out: Run = { worstMean: 0, worstHeld: 0, heldSamples: 0 };
  for (let i = 0; i < Math.round(seconds * 120); i++) {
    m.step(DT);
    const left = num(m, "leftSpeed");
    const right = num(m, "rightSpeed");
    out.worstMean = Math.max(out.worstMean, Math.abs((left + right) / 2 - num(m, "carrierSpeed")));
    if (m.leftHeld !== m.rightHeld && num(m, "carrierSpeed") > 1) {
      const free = m.leftHeld ? right : left;
      const held = m.leftHeld ? left : right;
      out.worstHeld = Math.max(out.worstHeld, Math.abs(free - 2 * num(m, "carrierSpeed")), Math.abs(held));
      out.heldSamples++;
    }
  }
  return out;
}

describe("E11 open differential", () => {
  it("keeps the mean of the wheel speeds at the cage speed for 60 s at the default setting", () => {
    const m = make();
    const r = run(m, 60);
    expect(num(m, "carrierSpeed")).toBeCloseTo(4, 9);
    expect(r.worstMean).toBeLessThan(MEAN_TOLERANCE);
    expect(num(m, "leftSpeed")).toBeCloseTo(4, 6);
    expect(num(m, "rightSpeed")).toBeCloseTo(4, 6);
    expect(m.criterion.met).toBe(true);
  });

  it("turns the free wheel at twice the cage speed when the left wheel is stopped, for 60 s", () => {
    const m = make();
    m.leftHeld = true;
    const r = run(m, 60);
    expect(r.heldSamples).toBeGreaterThan(6000);
    expect(r.worstMean).toBeLessThan(MEAN_TOLERANCE);
    expect(r.worstHeld).toBeLessThan(HELD_TOLERANCE);
    expect(num(m, "leftSpeed")).toBeCloseTo(0, 6);
    expect(num(m, "rightSpeed")).toBeCloseTo(8, 3);
    expect(num(m, "freeWheelRatio")).toBeCloseTo(2, 6);
    expect(m.criterion.met).toBe(true);
  });

  it("does the same for the right wheel at the fastest cage speed, and keeps the mean while the brake is applied and released", () => {
    const m = make();
    m.targetSpeed = CARRIER_SPEED_MAX;
    expect(run(m, 5).worstMean).toBeLessThan(MEAN_TOLERANCE);
    m.rightHeld = true;
    const held = run(m, 30);
    expect(num(m, "leftSpeed")).toBeCloseTo(2 * CARRIER_SPEED_MAX, 3);
    expect(num(m, "rightSpeed")).toBeCloseTo(0, 6);
    expect(held.worstHeld).toBeLessThan(HELD_TOLERANCE);
    m.rightHeld = false;
    const freed = run(m, 30);
    expect(freed.worstMean).toBeLessThan(MEAN_TOLERANCE);
    expect(num(m, "leftSpeed")).toBeCloseTo(CARRIER_SPEED_MAX, 3);
    expect(num(m, "rightSpeed")).toBeCloseTo(CARRIER_SPEED_MAX, 3);
    expect(m.criterion.met).toBe(true);
  });

  it("sends the speed to the wheel with less resistance when one pedal is pressed, keeping the mean", () => {
    const m = make();
    m.rightDrag = 1;
    const r = run(m, 60);
    expect(r.worstMean).toBeLessThan(MEAN_TOLERANCE);
    const left = num(m, "leftSpeed");
    const right = num(m, "rightSpeed");
    expect(left).toBeGreaterThan(num(m, "carrierSpeed"));
    expect(right).toBeLessThan(num(m, "carrierSpeed"));
    expect(left).toBeLessThan(2 * num(m, "carrierSpeed"));
    expect(m.criterion.met).toBe(true);
  });

  it("stalls the cage when both wheels are held, and turns again when they are let go", () => {
    const m = make();
    run(m, 2);
    m.leftHeld = true;
    m.rightHeld = true;
    run(m, 1);
    expect(num(m, "carrierSpeed")).toBe(0);
    expect(num(m, "leftSpeed")).toBe(0);
    expect(num(m, "rightSpeed")).toBe(0);
    m.leftHeld = false;
    m.rightHeld = false;
    run(m, 3);
    expect(num(m, "leftSpeed")).toBeCloseTo(4, 6);
  });

  it("makes the gear train agree: wheel angles follow the spider spin through the tooth counts", () => {
    const m = make();
    m.leftHeld = true;
    run(m, 10);
    expect(m.leftAngle - m.carrierAngle).toBeCloseTo((10 / 16) * m.spiderAngle, 9);
    expect(m.rightAngle - m.carrierAngle).toBeCloseTo(-(10 / 16) * m.spiderAngle, 9);
    expect(m.leftAngle - m.carrierAngle).toBeLessThan(0);
  });

  it("is repeatable from the same seed and reset restores the start", () => {
    const a = make();
    const b = make();
    a.leftHeld = true;
    b.leftHeld = true;
    run(a, 3);
    run(b, 3);
    expect(a.metrics).toEqual(b.metrics);
    a.targetSpeed = 7;
    a.rightDrag = 0.5;
    a.reset();
    expect(a.leftHeld).toBe(false);
    expect(a.targetSpeed).toBe(4);
    expect(a.rightDrag).toBe(0);
    expect(num(a, "carrierSpeed")).toBe(0);
    expect(num(a, "maxMeanSpeedError")).toBe(0);
  });
});
