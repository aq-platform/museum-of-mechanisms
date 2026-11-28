import { describe, expect, it } from "vitest";
import { LOST_AFTER, PORT_SPEED, STUCK_AFTER } from "./constants";
import { Tracker } from "./tracker";
import type { PassEvent, StageGeometry } from "./tracker";

const box = (x0: number, x1: number, y = 0, z = 0) => ({ min: { x: x0, y: y - 1, z: z - 1 }, max: { x: x1, y: y + 1, z: z + 1 } });

/** M01 occupies x in [0, 2] and passes at x = 2; M02 occupies [2, 4] and passes at x = 4. Marbles travel along +x. */
function stages(holdIn?: string): StageGeometry[] {
  return [
    { id: "M01", exit: { position: { x: 2, y: 0, z: 0 }, heading: 0 }, volumes: [box(0, 2)], holdZones: holdIn === "M01" ? [box(0, 1)] : [] },
    { id: "M02", exit: { position: { x: 4, y: 0, z: 0 }, heading: 0 }, volumes: [box(2, 4)], holdZones: [] },
  ];
}

const at = (x: number, y = 0, z = 0) => ({ x, y, z });
const still = at(0);

describe("tracker: stages and passes", () => {
  it("finds the stage a marble is in from the stage volumes", () => {
    const t = new Tracker(stages(), [at(1), at(3), at(9)]);
    expect([0, 1, 2].map((i) => t.stageOf(i))).toEqual(["M01", "M02", null]);
  });

  it("counts one pass when a marble crosses the exit port, with its speed", () => {
    const events: PassEvent[] = [];
    const t = new Tracker(stages(), [at(1.9)], (e) => events.push(e));
    t.update(1, [at(2.1)], [{ x: 0.5, y: 0, z: 0.1 }]);
    expect(t.passCount("M01")).toBe(1);
    expect(t.passCount("M02")).toBe(0);
    expect(events).toHaveLength(1);
    expect(events[0]?.speed).toBeCloseTo(Math.hypot(0.5, 0.1));
    expect(t.stageOf(0)).toBe("M02");
    t.update(2, [at(2.3)], [still]);
    expect(t.passCount("M01")).toBe(1);
  });

  it("does not count a marble that crosses the port plane far from the port", () => {
    const t = new Tracker(stages(), [at(1.9, 0, 0.5)]);
    t.update(1, [at(2.1, 0, 0.5)], [still]);
    t.update(2, [at(1.9, 0.5, 0)], [still]);
    t.update(3, [at(2.1, 0.5, 0)], [still]);
    expect(t.passCount("M01")).toBe(0);
  });

  it("counts a marble that rolls back across the port as not having passed", () => {
    const t = new Tracker(stages(), [at(1.9)]);
    t.update(1, [at(2.1)], [still]);
    t.update(2, [at(1.9)], [still]);
    expect(t.passCount("M01")).toBe(0);
    t.update(3, [at(2.1)], [still]);
    expect(t.passCount("M01")).toBe(1);
  });

  it("flags passes outside the 0.3-0.8 m/s port standard", () => {
    const t = new Tracker(stages(), [at(1.9), at(1.9)]);
    t.update(1, [at(2.1), at(2.1)], [{ x: PORT_SPEED.min - 0.05, y: 0, z: 0 }, { x: PORT_SPEED.max, y: 0, z: 0 }]);
    expect(t.passes()).toHaveLength(2);
    expect(t.portViolations().map((p) => p.marble)).toEqual([0]);
  });
});

describe("tracker: lost marbles", () => {
  it("loses a marble that stays outside every volume for the grace period, for good", () => {
    const t = new Tracker(stages(), [at(1), at(1)]);
    const step = (time: number, x0: number): void => {
      t.update(time, [at(x0), at(1)], [still, still]);
    };
    step(0.5, 9);
    expect(t.lostCount()).toBe(0);
    step(0.5 + LOST_AFTER - 0.01, 9);
    expect(t.lostCount()).toBe(0);
    step(0.5 + LOST_AFTER, 9);
    expect(t.lostCount()).toBe(1);
    expect(t.lostMarbles()).toEqual([0]);
    step(5, 1);
    expect(t.lostCount()).toBe(1);
  });

  it("does not lose a marble that leaves the volumes and returns within the grace period", () => {
    const t = new Tracker(stages(), [at(1)]);
    t.update(0.2, [at(9)], [still]);
    t.update(0.4, [at(1)], [still]);
    t.update(5, [at(1)], [still]);
    expect(t.lostCount()).toBe(0);
  });
});

describe("tracker: stuck marbles", () => {
  it("reports a marble that has not moved for more than 15 s outside a hold zone, once", () => {
    const t = new Tracker(stages(), [at(1)]);
    t.update(STUCK_AFTER - 0.5, [at(1)], [still]);
    expect(t.stuckMarbles()).toEqual([]);
    t.update(STUCK_AFTER + 0.5, [at(1)], [still]);
    t.update(STUCK_AFTER + 1, [at(1)], [still]);
    expect(t.stuckMarbles()).toEqual([0]);
    expect(t.stuckEvents()).toEqual([{ marble: 0, stage: "M01", time: STUCK_AFTER + 0.5 }]);
  });

  it("restarts the clock when the marble moves, and clears the flag", () => {
    const t = new Tracker(stages(), [at(1)]);
    t.update(10, [at(1.05)], [still]);
    t.update(20, [at(1.05)], [still]);
    expect(t.stuckMarbles()).toEqual([]);
    t.update(26, [at(1.05)], [still]);
    expect(t.stuckMarbles()).toEqual([0]);
    t.update(27, [at(1.3)], [still]);
    expect(t.stuckMarbles()).toEqual([]);
  });

  it("lets a marble wait as long as it likes inside a hold zone", () => {
    const t = new Tracker(stages("M01"), [at(0.5)]);
    for (let time = 5; time <= 100; time += 5) t.update(time, [at(0.5)], [still]);
    expect(t.stuckEvents()).toEqual([]);
    // Leaving the zone starts the clock from there.
    t.update(105, [at(1.5)], [still]);
    t.update(105 + STUCK_AFTER - 1, [at(1.5)], [still]);
    expect(t.stuckEvents()).toEqual([]);
    t.update(105 + STUCK_AFTER + 1, [at(1.5)], [still]);
    expect(t.stuckEvents()).toHaveLength(1);
  });
});
