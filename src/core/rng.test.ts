import { describe, expect, it } from "vitest";
import { Rng } from "./rng";

const draw = (s: { next(): number }, n: number): number[] => Array.from({ length: n }, () => s.next());

describe("Rng", () => {
  it("gives the same sequence for the same seed and stream name", () => {
    expect(draw(new Rng(42).stream("E07"), 20)).toEqual(draw(new Rng(42).stream("E07"), 20));
  });

  it("gives different sequences for different seeds or names", () => {
    const base = draw(new Rng(42).stream("E07"), 8);
    expect(draw(new Rng(43).stream("E07"), 8)).not.toEqual(base);
    expect(draw(new Rng(42).stream("E08"), 8)).not.toEqual(base);
  });

  it("is not shifted by other streams: adding or drawing from one leaves another unchanged", () => {
    const alone = new Rng(7);
    const expected = draw(alone.stream("marble"), 50);

    const busy = new Rng(7);
    draw(busy.stream("E01"), 13);
    const marble = busy.stream("marble");
    draw(busy.stream("tour"), 99);
    expect(draw(marble, 50)).toEqual(expected);
  });

  it("returns the same stream object for a name, and reset replays it", () => {
    const rng = new Rng(5);
    const s = rng.stream("a");
    expect(rng.stream("a")).toBe(s);
    const first = draw(s, 10);
    rng.reset();
    expect(draw(s, 10)).toEqual(first);
  });

  it("produces values in [0, 1) with a plausible mean", () => {
    const s = new Rng(1).stream("stats");
    const xs = draw(s, 20000);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(xs.reduce((a, b) => a + b, 0) / xs.length).toBeCloseTo(0.5, 1);
  });

  it("int, range, pick and shuffle stay in bounds and keep their elements", () => {
    const s = new Rng(9).stream("helpers");
    for (let i = 0; i < 200; i++) {
      expect(s.int(6)).toBeGreaterThanOrEqual(0);
      expect(s.int(6)).toBeLessThan(6);
      const r = s.range(-2, 3);
      expect(r).toBeGreaterThanOrEqual(-2);
      expect(r).toBeLessThan(3);
    }
    expect(["a", "b", "c"]).toContain(s.pick(["a", "b", "c"]));
    expect(s.shuffle([1, 2, 3, 4, 5]).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(() => s.pick([])).toThrow();
  });
});
