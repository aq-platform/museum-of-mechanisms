import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { FREE, GRAVITY, HELD, INACTIVE, ParticleWater, RESTING } from "./water";

const make = (capacity = 40): ParticleWater => new ParticleWater(capacity, 0.001, new Rng(1).stream("water"));

describe("ParticleWater", () => {
  it("fills a basin, whose depth is the volume over the floor area", () => {
    const w = make();
    const b = w.addBasin(0, 0.5, -0.1, 0.1, 0.2);
    expect(w.fill(b, 10)).toBe(10);
    expect(b.count).toBe(10);
    expect(b.depth).toBeCloseTo((10 * 0.001) / (0.5 * 0.2), 12);
    w.step(1 / 120);
    for (const i of b.members) {
      expect(w.y[i]).toBeGreaterThanOrEqual(0.2);
      expect(w.y[i]).toBeLessThanOrEqual(b.surfaceY + 1e-12);
    }
  });

  it("lets an emitted particle fall as gravity says and land in the basin below", () => {
    const w = make();
    const b = w.addBasin(0, 1, -0.5, 0.5, 0);
    const i = w.emit(0.5, 1, 0, 0, 0, 0);
    expect(w.state[i]).toBe(FREE);
    const dt = 1 / 1000;
    let t = 0;
    while (w.state[i] === FREE) {
      w.step(dt);
      t += dt;
    }
    expect(w.state[i]).toBe(RESTING);
    expect(t).toBeCloseTo(Math.sqrt((2 * 1) / GRAVITY), 2);
    expect(b.count).toBe(1);
  });

  it("counts particles that miss every basin as lost, and returns them to the pool", () => {
    const w = make(2);
    const i = w.emit(5, 0, 0, 0, 0, 0);
    expect(i).toBeGreaterThanOrEqual(0);
    for (let k = 0; k < 600; k++) w.step(1 / 120);
    expect(w.lost).toBe(1);
    expect(w.state[i]).toBe(INACTIVE);
    expect(w.emit(0, 0, 0, 0, 0, 0)).toBeGreaterThanOrEqual(0);
  });

  it("hands the nearest resting particle to a carrier, and takes it back", () => {
    const w = make();
    const b = w.addBasin(0, 1, -0.5, 0.5, 0);
    w.fill(b, 20);
    const i = w.take(b, 0.2, 0);
    expect(w.state[i]).toBe(HELD);
    expect(b.count).toBe(19);
    for (const j of b.members) {
      const dj = ((w.x[j] as number) - 0.2) ** 2 + (w.z[j] as number) ** 2;
      const di = ((w.x[i] as number) - 0.2) ** 2 + (w.z[i] as number) ** 2;
      expect(dj).toBeGreaterThanOrEqual(di);
    }
    w.release(i, 0, 0, 0);
    expect(w.state[i]).toBe(FREE);
    expect(w.take(w.addBasin(2, 3, 0, 1, 0), 0, 0)).toBe(-1);
  });

  it("moves a basin with its water", () => {
    const w = make();
    const b = w.addBasin(0, 1, -0.5, 0.5, 0);
    w.fill(b, 5);
    const xs = b.members.map((i) => w.x[i] as number);
    w.moveBasin(b, 2, 0.5);
    b.members.forEach((i, k) => {
      expect(w.x[i]).toBeCloseTo((xs[k] as number) + 2, 12);
      expect(w.y[i]).toBeGreaterThanOrEqual(0.5);
    });
  });

  it("repeats the same water after reset when the stream is rewound", () => {
    const rng = new Rng(4);
    const w = new ParticleWater(10, 0.001, rng.stream("water"));
    const b = w.addBasin(0, 1, -0.5, 0.5, 0);
    w.fill(b, 10);
    const first = Array.from(w.x);
    rng.reset();
    w.reset();
    expect(b.count).toBe(0);
    w.fill(b, 10);
    expect(Array.from(w.x)).toEqual(first);
  });
});
