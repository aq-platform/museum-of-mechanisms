import { describe, expect, it } from "vitest";
import { RngStream } from "../../core/rng";
import { COUNT_STEPS, HOUR_PER_MINUTE, NOTCHES, RATE_DEFAULT, RATE_MAX, RATE_MIN, createModel, notchAfter } from "./model";
import type { CountWheelClockModel } from "./model";

const DT = 1 / 120;
const make = (): CountWheelClockModel => createModel(new RngStream("E06-test", 1));
const num = (m: CountWheelClockModel, key: string): number => m.metrics[key] as number;

interface Strike {
  hour: number;
  blows: number;
}

/** Runs the model and counts the blows between the moment each hour is reached and the next, from the metrics alone. */
function run(m: CountWheelClockModel, seconds: number): Strike[] {
  const strikes: Strike[] = [];
  let lastBlows = num(m, "blowsTotal");
  let hourAtRelease = 0;
  let hourSeen = num(m, "hour");
  let counted = 0;
  for (let i = 0; i < Math.round(seconds * 120); i++) {
    m.step(DT);
    const hour = num(m, "hour");
    if (hour !== hourSeen) {
      if (hourAtRelease !== 0) strikes.push({ hour: hourAtRelease, blows: counted });
      hourAtRelease = hour;
      hourSeen = hour;
      counted = 0;
    }
    const total = num(m, "blowsTotal");
    counted += total - lastBlows;
    lastBlows = total;
  }
  return strikes;
}

describe("E06 count-wheel striking clock model", () => {
  it("has twelve notches spaced one to twelve steps apart around the 78-step wheel", () => {
    expect(NOTCHES).toHaveLength(12);
    let previous = 0;
    NOTCHES.forEach((n, i) => {
      expect(n - previous).toBe(i + 1);
      previous = n;
    });
    expect(previous).toBe(COUNT_STEPS);
    expect(notchAfter(0)).toBe(1);
    expect(notchAfter(66)).toBe(78);
  });

  it("derives the 12:1 hand ratio from the motion work tooth counts", () => {
    expect(1 / HOUR_PER_MINUTE).toBeCloseTo(12, 12);
    const m = make();
    run(m, 100);
    expect(num(m, "minuteHandAngle") / num(m, "hourHandAngle")).toBeCloseTo(12, 9);
  });

  const SETTINGS = [
    { name: "default rate", rate: RATE_DEFAULT, seconds: 260 },
    { name: "slowest rate", rate: RATE_MIN, seconds: 800 },
    { name: "fastest rate", rate: RATE_MAX, seconds: 150 },
  ];
  for (const setting of SETTINGS) {
    it(`at the ${setting.name}, every hour from 1 to 12 strikes its own number over ${setting.seconds} simulated seconds`, () => {
      const m = make();
      m.clockRate = setting.rate;
      expect(m.metrics.clockRate).toBe(setting.rate);
      const strikes = run(m, setting.seconds);
      // At least a full day of hands: two passes through 1..12.
      expect(strikes.length).toBeGreaterThanOrEqual(setting.rate === RATE_MIN ? 12 : 24);
      const seen = new Set<number>();
      for (const s of strikes) {
        expect(s.blows).toBe(s.hour);
        seen.add(s.hour);
      }
      expect([...seen].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].slice(0, seen.size));
      expect(num(m, "mismatches")).toBe(0);
      expect(m.criterion.met).toBe(true);
    });
  }

  it("strikes 1 to 12 in turn from one o'clock, and the count wheel returns to its start after 78 blows", () => {
    const m = make();
    m.clockRate = RATE_MAX;
    const strikes = run(m, 16 * 6);
    const firstDay = strikes.slice(0, 12);
    expect(firstDay.map((s) => s.hour)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(firstDay.map((s) => s.blows)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const record = m.metrics.strikeCountByHour as number[];
    expect(record).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(num(m, "blowsTotal")).toBeGreaterThanOrEqual(78);
  });

  it("strikes through the Advance button, one hour each time, even when pressed repeatedly", () => {
    const m = make();
    m.clockRate = RATE_MIN;
    for (let hour = 1; hour <= 24; hour++) {
      m.advanceHour();
      m.advanceHour();
      for (let i = 0; i < 12 * 120; i++) m.step(DT);
      expect(num(m, "strikes")).toBe(hour);
      expect(num(m, "lastStrikeBlows")).toBe(((hour - 1) % 12) + 1);
      expect(num(m, "lastStrikeHour")).toBe(((hour - 1) % 12) + 1);
      expect(m.metrics.striking).toBe(false);
    }
    expect(m.criterion.met).toBe(true);
  });

  it("locks while waiting, lifts the lever at the warning and strikes at the hour", () => {
    const m = make();
    m.clockRate = RATE_MIN;
    for (let i = 0; i < 30 * 120; i++) m.step(DT);
    expect(m.trainState).toBe("locked");
    expect(num(m, "leverLift")).toBe(0);
    let sawWarning = false;
    let sawStrike = false;
    for (let i = 0; i < 40 * 120; i++) {
      m.step(DT);
      if (m.trainState === "warning") {
        sawWarning = true;
        expect(num(m, "secondsIntoHour")).toBeGreaterThanOrEqual(57 * 60);
        expect(num(m, "currentBlows")).toBe(0);
      }
      if (m.trainState === "striking") {
        sawStrike = true;
        expect(num(m, "leverLift")).toBeGreaterThan(0);
      }
    }
    expect(sawWarning && sawStrike).toBe(true);
  });

  it("clamps the hand speed and returns to the start on reset", () => {
    const m = make();
    const start = JSON.stringify(m.metrics);
    m.clockRate = 1e6;
    expect(m.clockRate).toBe(RATE_MAX);
    m.clockRate = 0;
    expect(m.clockRate).toBe(RATE_MIN);
    m.advanceHour();
    run(m, 30);
    m.reset();
    expect(JSON.stringify(m.metrics)).toBe(start);
  });
});
