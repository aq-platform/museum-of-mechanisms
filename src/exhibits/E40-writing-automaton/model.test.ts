import { describe, expect, it } from "vitest";
import { DEFAULT_WORD, INK_CAPACITY, LENGTH_TOLERANCE, MAX_LETTERS, PACE, TRACE_TOLERANCE, createModel } from "./model";
import type { WritingAutomatonModel } from "./model";
import type { Point, Stroke } from "./model/font";
import { WRITE_SPEED, targetStrokes } from "./model/paper";
import { distanceToStrokes, sampleStrokes } from "./model/trace";

const DT = 1 / 120;
const run = (m: WritingAutomatonModel, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(DT);
};
const num = (m: WritingAutomatonModel, key: string): number => m.metrics[key] as number;

/** The strokes of ink currently on the sheet, from the model's own record. */
function inkOnSheet(m: WritingAutomatonModel): Stroke[] {
  const out: Point[][] = [];
  for (let i = 0; i < m.inkCount; i++) {
    if (m.inkStart[i] === 1) out.push([]);
    (out[out.length - 1] as Point[]).push({ x: m.inkX[i] as number, y: m.inkY[i] as number });
  }
  return out;
}

interface Setting {
  label: string;
  word?: string;
  pace?: number;
}

const SETTINGS: Setting[] = [
  { label: "the default word at the default pace" },
  { label: "the widest eight-letter word at the fastest pace", word: "WWWWWWWW", pace: PACE.max },
  { label: "a typed word at the slowest pace", word: "Cams, 12!", pace: PACE.min },
];

describe("E40 writing automaton model (criterion: cams cut from a typed word write it in ink)", () => {
  for (const setting of SETTINGS) {
    it(`writes ${setting.label} within ${TRACE_TOLERANCE * 1000} mm of the target strokes in 60 s`, () => {
      const m = createModel();
      if (setting.word !== undefined) m.word = setting.word;
      if (setting.pace !== undefined) m.pace = setting.pace;
      const word = m.word;
      expect(word.length).toBeGreaterThan(0);
      expect(word.length).toBeLessThanOrEqual(MAX_LETTERS);
      run(m, 60);
      expect(m.criterion.met, m.criterion.detail).toBe(true);
      expect(num(m, "inkStray")).toBeLessThan(TRACE_TOLERANCE);
      expect(num(m, "camStray")).toBeLessThan(TRACE_TOLERANCE);
      expect(num(m, "camMissed")).toBeLessThan(TRACE_TOLERANCE);
      // The shaft turns at the cams' period divided by the pace, so the turns follow the kinematics.
      const period = m.cams.period / m.pace;
      expect(num(m, "period")).toBeCloseTo(period, 9);
      expect(num(m, "shaftOmega")).toBeCloseTo((2 * Math.PI) / period, 9);
      expect(m.shaftAngle).toBeCloseTo((2 * Math.PI * 60) / period, 6);
      expect(num(m, "turns")).toBe(Math.floor(60 / period));
      // Whatever has been inked so far lies on the target strokes and covers them when the word is finished.
      const target = targetStrokes(word);
      for (const stroke of inkOnSheet(m)) for (const p of stroke) expect(distanceToStrokes(p, target)).toBeLessThan(TRACE_TOLERANCE);
      expect(m.inkCount).toBeLessThan(INK_CAPACITY);
    });
  }

  it("lays down ink along every target stroke when a turn is finished", () => {
    for (const pace of [PACE.min, PACE.default, PACE.max]) {
      const m = createModel();
      m.pace = pace;
      run(m, m.cams.period / pace - 0.5 * DT);
      expect(num(m, "turns")).toBe(0);
      run(m, 2 * DT);
      expect(num(m, "turns")).toBe(1);
      const target = targetStrokes(DEFAULT_WORD);
      const ink = inkOnSheet(m);
      expect(ink.length).toBe(target.length);
      expect(num(m, "strokesWritten")).toBe(num(m, "targetStrokes"));
      // The ink is sampled once a step, so it may cut a corner by up to half the distance the pen moves in a step.
      const allowed = TRACE_TOLERANCE + 0.5 * pace * WRITE_SPEED * DT;
      for (const p of sampleStrokes(target, 0.0005)) expect(distanceToStrokes(p, ink), `pace ${pace}`).toBeLessThan(allowed);
      expect(Math.abs(num(m, "lastTurnInkLength") - num(m, "targetLength"))).toBeLessThan(LENGTH_TOLERANCE * num(m, "targetLength"));
      expect(m.criterion.met, m.criterion.detail).toBe(true);
    }
  });

  it("keeps a finished word on the paper until the pen touches down again", () => {
    const m = createModel();
    run(m, m.cams.period + 0.2);
    const epoch = m.inkEpoch;
    const count = m.inkCount;
    expect(count).toBeGreaterThan(0);
    run(m, 0.2);
    expect(m.inkEpoch).toBe(epoch);
    expect(m.inkCount).toBe(count);
    run(m, 5);
    expect(m.inkEpoch).toBeGreaterThan(epoch);
    expect(m.inkCount).toBeLessThan(count);
  });

  it("cuts new cams for a typed word, cleaned to A-Z and eight letters", () => {
    const m = createModel();
    const before = Array.from(m.cams.x.lift);
    const version = m.camVersion;
    m.word = "Hello, World!";
    expect(m.word).toBe("HELLOWOR");
    expect(m.camVersion).toBe(version + 1);
    expect(Array.from(m.cams.x.lift)).not.toEqual(before);
    expect(num(m, "letters")).toBe(8);
    m.word = "hello wor";
    expect(m.camVersion).toBe(version + 1);
    run(m, 5);
    expect(m.shaftAngle).toBeGreaterThan(0);
    m.word = "ab";
    expect(m.shaftAngle).toBe(0);
    expect(m.inkCount).toBe(0);
  });

  it("makes no claim for an empty word", () => {
    const m = createModel();
    m.word = "123";
    run(m, 30);
    expect(m.inkCount).toBe(0);
    expect(m.criterion.met).toBe(false);
  });

  it("restarts the word on rewrite and returns to the start on reset", () => {
    const m = createModel();
    run(m, 20);
    m.rewrite();
    expect(m.shaftAngle).toBe(0);
    expect(m.inkCount).toBe(0);
    m.word = "GEARS";
    m.pace = PACE.max;
    run(m, 10);
    m.reset();
    const fresh = createModel();
    expect(m.word).toBe(DEFAULT_WORD);
    expect(m.pace).toBe(PACE.default);
    run(m, 30);
    run(fresh, 30);
    expect(m.metrics).toEqual(fresh.metrics);
  });

  it("is deterministic", () => {
    const a = createModel();
    const b = createModel();
    run(a, 25);
    run(b, 25);
    expect(a.metrics).toEqual(b.metrics);
  });
});
