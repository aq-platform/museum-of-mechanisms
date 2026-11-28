import { describe, expect, it } from "vitest";
import { ARM, COUPLER, CRANK, ROCKER, createModel, solveInversor, solveWatt } from "./model";
import type { StraightLineModel } from "./model";

const num = (m: StraightLineModel, key: string): number => m.metrics[key] as number;

interface Setting {
  name: string;
  side: number;
  stroke: number;
  ratio: number;
  motor: number;
}

const SETTINGS: Setting[] = [
  { name: "default", side: 0.2, stroke: 0.15, ratio: 1, motor: 1.2 },
  { name: "short rhombus, long stroke, fast", side: 0.12, stroke: 0.24, ratio: 1.2, motor: 3 },
  { name: "wide rhombus, short stroke, slow", side: 0.29, stroke: 0.07, ratio: 0.8, motor: 0.5 },
];

function configure(s: Setting): StraightLineModel {
  const m = createModel();
  m.setRhombusSide(s.side);
  m.setStrokeHalf(s.stroke);
  m.setRockerRatio(s.ratio);
  m.motorSpeed = s.motor;
  return m;
}

/** Deviation and travel of a set of stepped tip positions, measured from scratch against the line through the stroke's ends. */
function measure(points: { x: number; y: number }[]): { travel: number; deviation: number } {
  let low = points[0] as { x: number; y: number };
  let high = low;
  for (const p of points) {
    if (p.y < low.y) low = p;
    if (p.y > high.y) high = p;
  }
  const dx = high.x - low.x;
  const dy = high.y - low.y;
  const travel = Math.hypot(dx, dy);
  let deviation = 0;
  for (const p of points) deviation = Math.max(deviation, Math.abs(((p.x - low.x) * dy - (p.y - low.y) * dx) / travel));
  return { travel, deviation };
}

describe("E18 straight-line linkages model", () => {
  for (const setting of SETTINGS) {
    it(`for ${setting.name}: the rhombus draws a line within 0.1% of travel over 60 simulated seconds`, () => {
      const m = configure(setting);
      const inversor: { x: number; y: number }[] = [];
      const watt: { x: number; y: number }[] = [];
      let worstLink = 0;
      for (let i = 0; i < 60 * 120 + 1; i++) {
        m.step(1 / 120);
        const p = m.inversor;
        inversor.push({ x: p.rx, y: p.ry });
        watt.push({ x: m.watt.px, y: m.watt.py });
        // Every link keeps its length as the linkage moves.
        const lengths = [
          Math.hypot(p.ax, p.ay) - ARM,
          Math.hypot(p.bx, p.by) - ARM,
          Math.hypot(p.px - p.ax, p.py - p.ay) - setting.side,
          Math.hypot(p.px - p.bx, p.py - p.by) - setting.side,
          Math.hypot(p.rx - p.ax, p.ry - p.ay) - setting.side,
          Math.hypot(p.rx - p.bx, p.ry - p.by) - setting.side,
          Math.hypot(p.px - CRANK, p.py) - CRANK,
        ];
        worstLink = Math.max(worstLink, ...lengths.map(Math.abs));
      }
      expect(worstLink).toBeLessThan(1e-9);

      const stepped = measure(inversor);
      expect(stepped.travel).toBeGreaterThan(2 * setting.stroke * 0.99);
      expect(stepped.travel).toBeLessThanOrEqual(2 * setting.stroke + 1e-9);
      expect(stepped.deviation / stepped.travel).toBeLessThan(0.001);

      expect(num(m, "peaucellierDeviationRatio")).toBeLessThan(0.001);
      expect(num(m, "peaucellierTravel")).toBeCloseTo(stepped.travel, 2);
      expect(m.criterion.met).toBe(true);

      // Watt's linkage covers the same stroke but is measurably less straight.
      const wattStepped = measure(watt);
      expect(wattStepped.travel).toBeGreaterThan(0.97 * num(m, "wattTravel"));
      expect(num(m, "wattDeviationRatio")).toBeGreaterThan(20 * num(m, "peaucellierDeviationRatio"));
      expect(num(m, "wattDeviationRatio")).toBeGreaterThan(wattStepped.deviation / wattStepped.travel - 1e-3);
      expect(num(m, "wattDeviationRatio")).toBeLessThan(0.1);
    });
  }

  it("the live offset metrics follow the stepped tip positions", () => {
    const m = createModel();
    let largest = 0;
    for (let i = 0; i < 20 * 120; i++) {
      m.step(1 / 120);
      largest = Math.max(largest, Math.abs(num(m, "wattOffset")));
      expect(Math.abs(num(m, "peaucellierOffset"))).toBeLessThanOrEqual(num(m, "peaucellierDeviation") + 1e-12);
    }
    expect(largest).toBeGreaterThan(0.5 * num(m, "wattDeviation"));
    expect(largest).toBeLessThanOrEqual(num(m, "wattDeviation") * 1.01);
  });

  it("the solvers refuse positions the linkages cannot reach", () => {
    expect(solveInversor(0.2, Math.PI)).toBeNull();
    expect(solveWatt(1, 1.5)).toBeNull();
    expect(solveWatt(1, 0)?.px).toBeCloseTo(ROCKER, 9);
    expect(solveWatt(1, 0)?.py).toBeCloseTo(COUPLER / 2, 9);
  });

  it("settings are clamped, the stroke follows what the linkage can reach, and reset restores everything", () => {
    const m = createModel();
    const start = JSON.stringify(m.metrics);
    m.setRhombusSide(5);
    expect(m.rhombusSide).toBe(0.3);
    m.setStrokeHalf(5);
    expect(m.strokeHalf).toBe(0.25);
    m.setRockerRatio(0);
    expect(m.rockerRatio).toBe(0.75);
    m.motorSpeed = 3;
    for (let i = 0; i < 500; i++) m.step(1 / 120);
    expect(num(m, "peaucellierTravel")).toBeLessThanOrEqual(0.5 + 1e-9);
    expect(m.criterion.met).toBe(true);
    m.reset();
    expect(JSON.stringify(m.metrics)).toBe(start);
  });

  it("two runs with the same settings are identical", () => {
    const a = createModel();
    const b = createModel();
    for (let i = 0; i < 1000; i++) {
      a.step(1 / 120);
      b.step(1 / 120);
    }
    expect(a.metrics).toEqual(b.metrics);
  });
});
