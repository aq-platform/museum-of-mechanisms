import { describe, expect, it } from "vitest";
import { MOVE_TIME, LiftController, TIMING, travelled } from "./controller";
import { GATE_POINT, GONDOLAS, PITCH, WHEEL, cradlePose } from "./geometry";
import type { Body } from "./controller";

const STEP = 1 / 120;

/** A marble at rest at `position`. */
const resting = (position: { x: number; y: number; z: number }): Body => ({ position, velocity: { x: 0, y: 0, z: 0 } });

/** Runs the controller for `seconds`. */
function run(control: LiftController, seconds: number, marbles: readonly Body[]): void {
  for (let i = 0; i < Math.round(seconds / STEP); i++) control.step(STEP, marbles);
}

/** Where a marble sits in the cradle at `slot`, against its stop. */
function inCradle(control: LiftController, slot: number): Body {
  const pose = cradlePose(control.phi(slot), control.tips[slot] as number);
  return resting({ x: pose.position.x, y: pose.position.y + 0.005, z: pose.position.z });
}

describe("the wheel's motion", () => {
  it("goes from 0 to 1 smoothly in the time of a quarter turn", () => {
    expect(travelled(0)).toBe(0);
    expect(travelled(MOVE_TIME)).toBeCloseTo(1, 12);
    let last = 0;
    for (let t = 0; t <= MOVE_TIME; t += 0.01) {
      const x = travelled(t);
      expect(x).toBeGreaterThanOrEqual(last - 1e-12);
      last = x;
    }
  });

  it("never carries a marble faster than the carrying speed, and gets there at the set acceleration", () => {
    const length = PITCH * WHEEL.radius;
    let fastest = 0;
    for (let t = 0; t < MOVE_TIME; t += 0.001) fastest = Math.max(fastest, ((travelled(t + 0.001) - travelled(t)) * length) / 0.001);
    expect(fastest).toBeLessThanOrEqual(TIMING.carry + 1e-6);
    expect(fastest).toBeGreaterThan(TIMING.carry - 0.01);
    expect((travelled(0.05) * length) / 0.05 ** 2).toBeCloseTo(TIMING.accel / 2, 3);
  });
});

describe("the wheel's drive", () => {
  it("rests with the gate open while nothing is aboard", () => {
    const control = new LiftController();
    run(control, 20, []);
    expect(control.phase).toBe("dwell");
    expect(control.index).toBe(0);
    expect(control.gate).toBe(1);
  });

  it("turns a quarter, with the gate and stops shut, once a marble has settled in the cradle at the bottom", () => {
    const control = new LiftController();
    const marble = inCradle(control, control.bottom());
    run(control, 0.3, [marble]);
    expect(control.phase).toBe("moving");
    expect(control.gate).toBe(0);
    expect(control.stops.every((s) => s === 0)).toBe(true);
    run(control, MOVE_TIME, [marble]);
    expect(control.index).toBe(1);
    expect(control.angle()).toBeCloseTo(PITCH, 9);
  });

  it("waits while a marble is on its way to the gate or still rolling in the cradle", () => {
    const control = new LiftController();
    const aboard = inCradle(control, control.bottom());
    const coming = resting({ x: GATE_POINT.x, y: GATE_POINT.y, z: GATE_POINT.z });
    run(control, 2, [aboard, coming]);
    expect(control.index).toBe(0);
    expect(control.phase).not.toBe("moving");
    const rolling: Body = { position: aboard.position, velocity: { x: 0.3, y: 0, z: 0 } };
    const idle = new LiftController();
    run(idle, 2, [rolling]);
    expect(idle.phase).not.toBe("moving");
  });

  it("opens the stop of the cradle at the top and tips it, and waits until the marble in it has gone before it turns", () => {
    const control = new LiftController();
    control.index = 2;
    const top = control.top();
    const there = inCradle(control, top);
    // A marble in another cradle is what keeps the wheel turning.
    const other = inCradle(control, (control.bottom() + 1) % GONDOLAS);
    run(control, 2, [there, other]);
    expect(control.stops[top]).toBe(1);
    expect(control.tips[top]).toBe(1);
    expect(control.phase).toBe("dwell");
    expect(control.index).toBe(2);
    run(control, 0.5, [other]);
    expect(control.phase).not.toBe("dwell");
  });

  it("puts the cradle that is coming up to the top, and only that one, on the tip before it arrives", () => {
    const control = new LiftController();
    const marble = inCradle(control, control.bottom());
    run(control, 0.3, [marble]);
    expect(control.phase).toBe("moving");
    const arriving = (control.bottom() + 1) % GONDOLAS;
    run(control, MOVE_TIME - 0.05, [marble]);
    control.tips.forEach((tip, i) => {
      if (i === arriving) expect(tip).toBeGreaterThan(0.9);
      else expect(tip).toBe(0);
    });
  });

  it("returns to the start on reset", () => {
    const control = new LiftController();
    const marble = inCradle(control, control.bottom());
    run(control, 4, [marble]);
    expect(control.index).toBeGreaterThan(0);
    control.reset();
    expect(control.index).toBe(0);
    expect(control.phase).toBe("dwell");
    expect(control.gate).toBe(1);
    expect(control.angle()).toBe(0);
    expect(control.tips.every((t) => t === 0)).toBe(true);
  });
});
