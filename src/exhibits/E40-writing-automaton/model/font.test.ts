import { describe, expect, it } from "vitest";
import { GLYPHS, LETTERS, glyph } from "./font";

describe("single-stroke font", () => {
  it("covers A-Z and nothing else", () => {
    expect(LETTERS).toBe("ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    expect(Object.keys(GLYPHS).sort().join("")).toBe(LETTERS);
    expect(() => glyph("a")).toThrow();
    expect(() => glyph("1")).toThrow();
  });

  it("gives every letter strokes of at least two distinct points inside its cell", () => {
    for (const letter of LETTERS) {
      const g = glyph(letter);
      expect(g.advance).toBeGreaterThan(0.3);
      expect(g.strokes.length).toBeGreaterThanOrEqual(1);
      for (const stroke of g.strokes) {
        expect(stroke.length).toBeGreaterThanOrEqual(2);
        let length = 0;
        for (let i = 1; i < stroke.length; i++) {
          length += Math.hypot(stroke[i]!.x - stroke[i - 1]!.x, stroke[i]!.y - stroke[i - 1]!.y);
        }
        expect(length).toBeGreaterThan(0.3);
        for (const p of stroke) {
          expect(p.x).toBeGreaterThanOrEqual(-1e-9);
          expect(p.x).toBeLessThanOrEqual(g.advance + 1e-9);
          expect(p.y).toBeGreaterThanOrEqual(-1e-9);
          expect(p.y).toBeLessThanOrEqual(1 + 1e-9);
        }
      }
    }
  });

  it("draws different shapes for different letters", () => {
    const keys = new Set(LETTERS.split("").map((l) => JSON.stringify(glyph(l).strokes)));
    expect(keys.size).toBe(26);
  });
});
