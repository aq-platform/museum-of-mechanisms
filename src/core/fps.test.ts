import { describe, expect, it } from "vitest";
import { FpsCounter } from "./fps";

describe("FpsCounter (R24)", () => {
  it("reports frames per second over each window", () => {
    const c = new FpsCounter(0.5);
    let produced = 0;
    for (let i = 0; i < 31; i++) if (c.frame(1 / 60)) produced++;
    expect(produced).toBe(1);
    expect(c.fps).toBeCloseTo(60, 5);
    for (let i = 0; i < 16; i++) c.frame(1 / 30);
    expect(c.fps).toBeCloseTo(30, 5);
  });

  it("is zero before the first window ends, ignores bad frame times, and resets", () => {
    const c = new FpsCounter(0.5);
    expect(c.frame(0)).toBe(false);
    expect(c.frame(Number.NaN)).toBe(false);
    expect(c.frame(0.1)).toBe(false);
    expect(c.fps).toBe(0);
    c.frame(0.5);
    expect(c.fps).toBeGreaterThan(0);
    c.reset();
    expect(c.fps).toBe(0);
  });
});
