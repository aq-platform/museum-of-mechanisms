import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { GATE, HAMMER_MASS, LOBES, WATER } from "./geometry";
import { createModel } from "./model";
import type { WheelModel } from "./model";
import { RESTING } from "../E29-archimedes-screw/water";

const DT = 1 / 120;

function make(settings: { gate?: number; lobes?: number; hammerMass?: number } = {}): WheelModel {
  const m = createModel(new Rng(7).stream("E31"));
  if (settings.gate !== undefined) m.gate = settings.gate;
  if (settings.lobes !== undefined) m.lobes = settings.lobes;
  if (settings.hammerMass !== undefined) m.hammerMass = settings.hammerMass;
  return m;
}

function run(m: WheelModel, seconds: number): void {
  const steps = Math.round(seconds * 120);
  for (let i = 0; i < steps; i++) m.step(DT);
}

const num = (m: WheelModel, key: string): number => m.metrics[key] as number;

const SETTINGS = [
  { name: "the default setting", settings: {} },
  { name: "a wide gate, five lobes and a light hammer", settings: { gate: 1, lobes: 5, hammerMass: 1 } },
  { name: "a half-open gate, two lobes and a heavy hammer", settings: { gate: 0.5, lobes: 2, hammerMass: 5 } },
];

describe("E31 strikes per lobe per turn (run through the model)", () => {
  for (const { name, settings } of SETTINGS) {
    it(`strikes once per lobe every turn at ${name}`, () => {
      const m = make(settings);
      const lobes = m.lobes;
      run(m, 30);
      const turns = num(m, "wheelTurns");
      const strikes = num(m, "strikes");
      run(m, 60);
      expect(m.criterion.met, m.criterion.detail).toBe(true);
      expect(num(m, "strikesPerTurn")).toBeGreaterThan(lobes - 0.25);
      expect(num(m, "strikesPerTurn")).toBeLessThan(lobes + 0.25);
      // The strikes counted in the last 60 s against the turns the wheel made in them: one per lobe per turn.
      const turned = num(m, "wheelTurns") - turns;
      const struck = num(m, "strikes") - strikes;
      expect(turned).toBeGreaterThan(5);
      expect(Math.abs(struck - lobes * turned)).toBeLessThanOrEqual(1.5);
      expect(num(m, "lostVolume")).toBe(0);
      expect(num(m, "waterFlow")).toBeGreaterThan(0);
    });
  }

  it("counts a strike only when the head is on the anvil", () => {
    const m = make();
    let seen = 0;
    for (let i = 0; i < 40 * 120; i++) {
      const before = num(m, "strikes");
      m.step(DT);
      if (num(m, "strikes") > before) {
        seen++;
        expect(num(m, "hammerAngle")).toBe(0);
        expect(num(m, "strikeSpeed")).toBeGreaterThan(0.3);
      }
    }
    expect(seen).toBeGreaterThan(20);
  });

  it("gives the same count after the cam drum is changed in mid-run", () => {
    const m = make();
    run(m, 20);
    m.lobes = 3;
    expect(m.criterion.met).toBe(false);
    run(m, 40);
    expect(m.criterion.met, m.criterion.detail).toBe(true);
    expect(num(m, "strikesPerTurn")).toBeCloseTo(3, 0);
  });
});

describe("E31 water drives the wheel", () => {
  it("turns faster with more water, and stops when the gate is shut", () => {
    const speeds = [0.3, 0.6, 1].map((gate) => {
      const m = make({ gate });
      run(m, 40);
      let sum = 0;
      for (let i = 0; i < 20 * 120; i++) {
        m.step(DT);
        sum += num(m, "wheelSpeed");
      }
      return sum / (20 * 120);
    });
    expect(speeds[0]).toBeGreaterThan(0.2);
    expect(speeds[1]).toBeGreaterThan(speeds[0]!);
    expect(speeds[2]).toBeGreaterThan(speeds[1]!);

    const shut = make({ gate: 1 });
    run(shut, 20);
    expect(num(shut, "wheelSpeed")).toBeGreaterThan(0.5);
    shut.gate = 0;
    run(shut, 30);
    expect(num(shut, "wheelSpeed")).toBeLessThan(0.01);
    const strikes = num(shut, "strikes");
    run(shut, 10);
    expect(num(shut, "strikes")).toBe(strikes);
    expect(num(shut, "waterFlow")).toBe(0);
    expect(shut.criterion.met).toBe(false);
  });

  it("is turned by the weight of the water in its buckets", () => {
    const m = make();
    expect(num(m, "wheelSpeed")).toBe(0);
    expect(num(m, "waterTorque")).toBe(0);
    run(m, 20);
    expect(num(m, "waterTorque")).not.toBe(0);
    expect(num(m, "wheelSpeed")).toBeGreaterThan(0.3);
  });

  it("keeps every drop of water", () => {
    const m = make({ gate: 1 });
    run(m, 30);
    const resting = [...m.water.state].filter((s) => s === RESTING).length;
    expect(resting).toBe(m.upperTank.count + m.tailTank.count);
    expect(m.water.lost).toBe(0);
    expect(num(m, "releasedVolume")).toBeGreaterThan(0.01);
    expect(m.upperTank.count + m.tailTank.count).toBeLessThanOrEqual(WATER.count);
  });
});

describe("E31 mechanism", () => {
  it("clamps the controls to their ranges", () => {
    const m = make();
    m.gate = 4;
    m.lobes = 40;
    m.hammerMass = -1;
    expect(m.gate).toBe(GATE.max);
    expect(m.lobes).toBe(LOBES.max);
    expect(m.hammerMass).toBe(HAMMER_MASS.min);
    m.lobes = 3.4;
    expect(m.lobes).toBe(3);
  });

  it("returns to its start on reset", () => {
    const rng = new Rng(3);
    const m = createModel(rng.stream("E31"));
    const start = JSON.stringify(m.metrics);
    m.gate = 1;
    m.lobes = 2;
    run(m, 20);
    rng.reset();
    m.reset();
    expect(JSON.stringify(m.metrics)).toBe(start);
    expect(m.upperTank.count).toBe(WATER.count);
  });
});
