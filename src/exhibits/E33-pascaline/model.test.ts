import { describe, expect, it } from "vitest";
import { CAPACITY, createModel, START_VALUE } from "./model";
import type { PascalineModel } from "./model";

const STEP = 1 / 120;

function run(m: PascalineModel, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(STEP);
}

const num = (m: PascalineModel, key: string): number => m.metrics[key] as number;

/** Runs until one more addition has finished and been checked (at most 60 s of simulated time). */
function settle(m: PascalineModel): void {
  const before = num(m, "additions");
  for (let i = 0; i < 60 * 120 && num(m, "additions") === before; i++) m.step(STEP);
  expect(num(m, "additions")).toBe(before + 1);
}

describe("E33 Pascaline", () => {
  it("rolls every wheel on 999999 + 1 and stays correct for 60 s at the default setting", () => {
    const m = createModel();
    expect(num(m, "value")).toBe(999999);
    run(m, 5);
    expect(num(m, "additions")).toBeGreaterThanOrEqual(1);
    expect(num(m, "carryOuts")).toBe(1);
    expect(num(m, "lastRolledWheels")).toBeLessThanOrEqual(6);
    run(m, 55);
    const additions = num(m, "additions");
    expect(additions).toBeGreaterThan(10);
    expect(num(m, "value")).toBe((START_VALUE + additions) % CAPACITY);
    expect(num(m, "wrongSums")).toBe(0);
    expect(m.criterion.met).toBe(true);
  });

  it("shows the first addition rolling all six wheels to zero", () => {
    const m = createModel();
    m.autoAdd = false;
    m.add();
    settle(m);
    expect(num(m, "value")).toBe(0);
    expect(m.metrics["digits"]).toEqual([0, 0, 0, 0, 0, 0]);
    expect(num(m, "lastRolledWheels")).toBe(6);
    expect(num(m, "carryOuts")).toBe(1);
    expect(Array.from(m.carryCounts)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(m.criterion.met).toBe(true);
  });

  it("adds a large number repeatedly at full stylus speed for 60 s", () => {
    const m = createModel();
    m.addend = 654321;
    m.entrySpeed = 4;
    run(m, 60);
    const additions = num(m, "additions");
    expect(additions).toBeGreaterThan(10);
    expect(num(m, "value")).toBe((START_VALUE + additions * 654321) % CAPACITY);
    expect(num(m, "wrongSums")).toBe(0);
    expect(m.criterion.met).toBe(true);
  });

  it("adds a series of visitor-entered numbers to hand-set wheels, including carries across every wheel", () => {
    const m = createModel();
    m.autoAdd = false;
    m.entrySpeed = 2;
    m.setWheels(0);
    let expected = 0;
    let simulated = 0;
    for (const n of [7, 93, 5000, 999999, 123456, 876544, 1, 99999, 900001, 0, 555555]) {
      m.addend = n;
      m.add();
      settle(m);
      expected = (expected + n) % CAPACITY;
      expect(num(m, "value")).toBe(expected);
      simulated += 1;
      expect(num(m, "additions")).toBe(simulated);
    }
    // 999999 + 1 once more, from the nines, rolls every wheel.
    m.setWheels(999999);
    m.addend = 1;
    m.add();
    settle(m);
    expect(num(m, "value")).toBe(0);
    expect(num(m, "lastRolledWheels")).toBe(6);
    expect(num(m, "wrongSums")).toBe(0);
    run(m, 60);
    expect(num(m, "value")).toBe(0);
    expect(m.criterion.met).toBe(true);
  });
});
