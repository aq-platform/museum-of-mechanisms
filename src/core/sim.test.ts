import { Sphere, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { Registry } from "./registry";
import type { Mechanism } from "./registry";
import { Rng } from "./rng";
import { FIXED_DT, MAX_STEPS_PER_ADVANCE, OFFSCREEN_SYNC_INTERVAL, Simulation } from "./sim";

function make(seed = 1): { sim: Simulation; registry: Registry; rng: Rng } {
  const registry = new Registry();
  const rng = new Rng(seed);
  return { sim: new Simulation(registry, rng), registry, rng };
}

/** A mechanism whose state is a random walk, so its trajectory depends on the seed and step count. */
function walker(id: string, rng: Rng, dts?: number[]): Mechanism & { value: number } {
  const stream = rng.stream(id);
  const m = {
    id,
    value: 0,
    step(dt: number) {
      dts?.push(dt);
      m.value += stream.range(-1, 1) * dt;
    },
    reset() {
      m.value = 0;
    },
    metrics: () => ({ value: m.value }),
  };
  return m;
}

describe("fixed step", () => {
  it("steps at exactly 1/120 s regardless of frame length", () => {
    const { sim, registry, rng } = make();
    const dts: number[] = [];
    registry.register(walker("E01", rng, dts));
    sim.advance(0.1);
    sim.advance(1 / 60);
    sim.advance(0.0031);
    expect(dts.length).toBeGreaterThan(10);
    expect(dts.every((d) => d === FIXED_DT)).toBe(true);
  });

  it("accumulates fractional frames without losing time", () => {
    const { sim } = make();
    let steps = 0;
    for (let i = 0; i < 600; i++) steps += sim.advance(1 / 60);
    expect(steps).toBe(1200);
    expect(sim.time).toBeCloseTo(10, 9);
  });

  it("time scale changes the number of steps, never dt", () => {
    const fast = make();
    const slow = make();
    const dtsFast: number[] = [];
    const dtsSlow: number[] = [];
    fast.registry.register(walker("E01", fast.rng, dtsFast));
    slow.registry.register(walker("E01", slow.rng, dtsSlow));
    fast.sim.setTimeScale(4);
    slow.sim.setTimeScale(0.25);
    for (let i = 0; i < 60; i++) {
      fast.sim.advance(1 / 60);
      slow.sim.advance(1 / 60);
    }
    expect(fast.sim.stepCount).toBe(480);
    expect(slow.sim.stepCount).toBe(30);
    expect([...dtsFast, ...dtsSlow].every((d) => d === FIXED_DT)).toBe(true);
  });

  it("clamps the time scale to 0.25-4 and ignores NaN", () => {
    const { sim } = make();
    sim.setTimeScale(100);
    expect(sim.timeScale).toBe(4);
    sim.setTimeScale(0);
    expect(sim.timeScale).toBe(0.25);
    sim.setTimeScale(Number.NaN);
    expect(sim.timeScale).toBe(0.25);
  });

  it("caps catch-up after a very long frame", () => {
    const { sim } = make();
    sim.setTimeScale(4);
    expect(sim.advance(1000)).toBeLessThanOrEqual(MAX_STEPS_PER_ADVANCE);
    expect(sim.advance(-5)).toBe(0);
  });
});

describe("determinism", () => {
  const run = (seed: number, frames: number[]): number => {
    const { sim, registry, rng } = make(seed);
    const a = walker("E01", rng);
    registry.register(a);
    for (const f of frames) sim.advance(f);
    return a.value;
  };

  it("gives the same state after the same number of steps with the same seed, however the frames fall", () => {
    const smooth = run(42, Array<number>(120).fill(1 / 60));
    const jittery = run(42, [0.05, 0.1, 0.025, 0.2, 0.125, 0.2, 0.25, 0.25, 0.25, 0.25, 0.25, 0.05]);
    expect(jittery).toBe(smooth);
    expect(run(42, Array<number>(120).fill(1 / 60))).toBe(smooth);
  });

  it("differs for a different seed", () => {
    const frames = Array<number>(60).fill(1 / 60);
    expect(run(1, frames)).not.toBe(run(2, frames));
  });

  it("is independent of registration order and of other exhibits", () => {
    const one = make(3);
    const a1 = walker("E05", one.rng);
    one.registry.register(a1);
    one.sim.run(2);

    const two = make(3);
    two.registry.register(walker("E40", two.rng));
    const a2 = walker("E05", two.rng);
    two.registry.register(a2);
    two.registry.register(walker("E01", two.rng));
    two.sim.run(2);

    expect(a2.value).toBe(a1.value);
  });

  it("steps in catalog order whatever the registration order", () => {
    const { sim, registry } = make();
    const order: string[] = [];
    for (const id of ["M02", "E10", "E02", "M01"]) registry.register({ id, step: () => order.push(id) });
    sim.stepN(1);
    expect(order).toEqual(["E02", "E10", "M01", "M02"]);
  });
});

describe("operating", () => {
  it("is registered, not paused, and not thrown", () => {
    const { registry } = make();
    expect(registry.isOperating("E01")).toBe(false);
    registry.register({ id: "E01", step: () => undefined });
    expect(registry.isOperating("E01")).toBe(true);
    registry.setPaused("E01", true);
    expect(registry.isOperating("E01")).toBe(false);
    expect(registry.status("E01")).toBe("paused");
    registry.setPaused("E01", false);
    expect(registry.status("E01")).toBe("running");
    expect(registry.status("E02")).toBe("notOperating");
  });

  it("marks a mechanism not operating once its step throws, and stops stepping it", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { sim, registry } = make();
    let calls = 0;
    let other = 0;
    registry.register({
      id: "E01",
      step: () => {
        calls++;
        throw new Error("boom");
      },
    });
    registry.register({ id: "E02", step: () => other++ });
    sim.stepN(5);
    expect(calls).toBe(1);
    expect(other).toBe(5);
    expect(registry.isOperating("E01")).toBe(false);
    expect(registry.status("E01")).toBe("notOperating");
    expect(registry.isOperating("E02")).toBe(true);
    expect(err).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });

  it("does not step a paused mechanism", () => {
    const { sim, registry } = make();
    let n = 0;
    registry.register({ id: "E01", step: () => n++ });
    registry.setPaused("E01", true);
    sim.stepN(10);
    expect(n).toBe(0);
  });

  it("refuses unknown and duplicate ids", () => {
    const { registry } = make();
    expect(() => registry.register({ id: "E41", step: () => undefined })).toThrow();
    registry.register({ id: "E01", step: () => undefined });
    expect(() => registry.register({ id: "E01", step: () => undefined })).toThrow();
  });
});

describe("resetAll", () => {
  it("returns mechanisms, streams, clock and listeners to the start", () => {
    const { sim, registry, rng } = make(11);
    const a = walker("E01", rng);
    registry.register(a);
    sim.run(1);
    const afterOneSecond = a.value;
    registry.setPaused("E01", true);
    const resets = vi.fn();
    sim.resets.on(resets);

    sim.resetAll();
    expect(a.value).toBe(0);
    expect(sim.stepCount).toBe(0);
    expect(registry.isOperating("E01")).toBe(true);
    expect(resets).toHaveBeenCalledTimes(1);

    sim.run(1);
    expect(a.value).toBe(afterOneSecond);
  });
});

describe("off-screen throttling (R23)", () => {
  it("always steps, and only throttles syncing", () => {
    const { sim, registry } = make();
    let steps = 0;
    let syncs = 0;
    registry.register({
      id: "E01",
      step: () => steps++,
      sync: () => syncs++,
      bounds: new Sphere(new Vector3(100, 0, 0), 1),
    });
    const frames = OFFSCREEN_SYNC_INTERVAL * 5;
    for (let i = 0; i < frames; i++) {
      sim.advance(1 / 60);
      sim.sync(() => false);
    }
    expect(steps).toBe(frames * 2);
    expect(syncs).toBe(5);

    syncs = 0;
    for (let i = 0; i < 10; i++) sim.sync(() => true);
    expect(syncs).toBe(10);
  });

  it("syncs mechanisms with no bounds every frame", () => {
    const { sim, registry } = make();
    let syncs = 0;
    registry.register({ id: "E01", step: () => undefined, sync: () => syncs++ });
    for (let i = 0; i < 10; i++) sim.sync(() => false);
    expect(syncs).toBe(10);
  });

  it("returns to an off-screen mechanism with continuous state", () => {
    const { sim, registry, rng } = make(4);
    const a = walker("E01", rng);
    registry.register({ ...a, step: (dt) => a.step(dt), bounds: new Sphere(new Vector3(0, 0, 0), 1) });
    sim.run(3);
    expect(a.value).not.toBe(0);
    const reference = make(4);
    const b = walker("E01", reference.rng);
    reference.registry.register(b);
    reference.sim.run(3);
    expect(a.value).toBe(b.value);
  });
});

describe("afterStep", () => {
  it("fires once per fixed step, after the mechanisms have stepped", () => {
    const { sim, registry } = make();
    const order: string[] = [];
    registry.register({ id: "E01", step: () => order.push("step") });
    sim.afterStep.on((dt) => order.push(`after ${dt === FIXED_DT ? "dt" : "?"}`));
    sim.stepN(2);
    expect(order).toEqual(["step", "after dt", "step", "after dt"]);
  });
});
