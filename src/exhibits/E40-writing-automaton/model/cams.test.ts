import { describe, expect, it } from "vitest";
import { Rng } from "../../../core/rng";
import { CAM_SAMPLES, camRadius, followerDisplacement, penAt, synthesizeCams } from "./cams";
import { LETTERS } from "./font";
import { LETTER_GAP, LETTER_HEIGHT, MAX_LETTERS, PAPER, PEN_LIFT, cleanWord, targetStrokes } from "./paper";
import { traceDeviation, traceInk } from "./trace";

/** Stated tolerance: the cams' ink stays within 0.15 mm of the target strokes and covers them to 0.15 mm. */
const TOLERANCE = 0.00015;

function randomWord(rng: { int(n: number): number }): string {
  const length = 1 + rng.int(MAX_LETTERS);
  let word = "";
  for (let i = 0; i < length; i++) word += LETTERS[rng.int(LETTERS.length)];
  return word;
}

describe("cleanWord", () => {
  it("upper-cases, drops non-letters and keeps at most 8 letters", () => {
    expect(cleanWord("Hello, World!")).toBe("HELLOWOR");
    expect(cleanWord("a1b2")).toBe("AB");
    expect(cleanWord("")).toBe("");
  });
});

describe("target strokes", () => {
  it("fit on the paper for the widest word", () => {
    const strokes = targetStrokes("WWWWWWWW");
    for (const stroke of strokes) {
      for (const p of stroke) {
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(PAPER.width);
        expect(p.y).toBeGreaterThan(0);
        expect(p.y).toBeLessThan(PAPER.height);
      }
    }
  });

  it("advance letter by letter", () => {
    const one = targetStrokes("I");
    const two = targetStrokes("II");
    expect(two.length).toBe(2 * one.length);
    const shift = two[one.length]![0]!.x - one[0]![0]!.x;
    expect(shift).toBeCloseTo(0.4 * LETTER_HEIGHT + LETTER_GAP, 9);
  });

  it("reject text that was not cleaned", () => {
    expect(() => targetStrokes("abc")).toThrow();
    expect(() => targetStrokes("ABCDEFGHI")).toThrow();
  });
});

describe("cam synthesis", () => {
  it("is deterministic", () => {
    const a = synthesizeCams("MUSEUM");
    const b = synthesizeCams("MUSEUM");
    expect(Array.from(a.x.lift)).toEqual(Array.from(b.x.lift));
    expect(a.period).toBe(b.period);
  });

  it("makes cams that differ with the word", () => {
    expect(Array.from(synthesizeCams("GEAR").x.lift)).not.toEqual(Array.from(synthesizeCams("CAMS").x.lift));
  });

  it("gives every cam CAM_SAMPLES non-negative, finite displacements and a positive outline radius", () => {
    const set = synthesizeCams("AUTOMATA".slice(0, MAX_LETTERS));
    for (const cam of [set.x, set.y, set.lift]) {
      expect(cam.lift.length).toBe(CAM_SAMPLES);
      for (const v of cam.lift) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(-1e-12);
      }
      for (let k = 0; k < 64; k++) expect(camRadius(cam, (k / 64) * 2 * Math.PI)).toBeGreaterThan(0);
    }
  });

  it("repeats every turn of the shaft", () => {
    const set = synthesizeCams("CAM");
    const a = followerDisplacement(set.x, 1.234);
    expect(followerDisplacement(set.x, 1.234 + 2 * Math.PI)).toBeCloseTo(a, 12);
    expect(followerDisplacement(set.x, 1.234 - 4 * Math.PI)).toBeCloseTo(a, 12);
  });

  it("starts and ends a turn with the pen up at the same place", () => {
    const set = synthesizeCams("HELLO");
    const start = penAt(set, 0);
    const end = penAt(set, 2 * Math.PI - 1e-6);
    expect(start.z).toBeCloseTo(PEN_LIFT, 9);
    expect(end.z).toBeCloseTo(PEN_LIFT, 9);
    expect(end.x).toBeCloseTo(start.x, 6);
    expect(end.y).toBeCloseTo(start.y, 6);
  });

  it("makes a flat cam set with no ink for an empty word", () => {
    const set = synthesizeCams("");
    expect(traceInk(set)).toEqual([]);
    expect(new Set(set.x.lift).size).toBe(1);
  });

  it("rejects text that was not cleaned", () => {
    expect(() => synthesizeCams("hello")).toThrow();
  });
});

describe("pen trace of the synthesized cams", () => {
  it("stays within tolerance of the target strokes for random words", () => {
    const rng = new Rng(40).stream("E40-test");
    for (let n = 0; n < 12; n++) {
      const word = randomWord(rng);
      const d = traceDeviation(synthesizeCams(word));
      expect(d.inkStrokes, word).toBe(d.targetStrokes);
      expect(d.stray, word).toBeLessThan(TOLERANCE);
      expect(d.missed, word).toBeLessThan(TOLERANCE);
    }
  });

  it("writes every letter of the font", () => {
    for (let i = 0; i < LETTERS.length; i += MAX_LETTERS) {
      const word = LETTERS.slice(i, i + MAX_LETTERS);
      const d = traceDeviation(synthesizeCams(word));
      expect(d.inkStrokes, word).toBe(d.targetStrokes);
      expect(d.stray, word).toBeLessThan(TOLERANCE);
      expect(d.missed, word).toBeLessThan(TOLERANCE);
    }
  });

  it("writes the widest eight-letter word without leaving the paper", () => {
    const set = synthesizeCams("WWWWWWWW");
    for (let k = 0; k < 4096; k++) {
      const p = penAt(set, (k / 4096) * 2 * Math.PI);
      expect(p.x).toBeGreaterThan(-1e-4);
      expect(p.x).toBeLessThan(PAPER.width + 1e-4);
      expect(p.y).toBeGreaterThan(-1e-4);
      expect(p.y).toBeLessThan(PAPER.height + 1e-4);
    }
  });

  it("takes longer to write longer words", () => {
    expect(synthesizeCams("ABCDEFGH").period).toBeGreaterThan(synthesizeCams("AB").period);
  });
});
