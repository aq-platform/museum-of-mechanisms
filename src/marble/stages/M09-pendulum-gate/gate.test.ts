import { describe, expect, it } from "vitest";
import { MARBLE } from "../../constants";
import { CONTACT, GateMonitor, PENDULUM } from "./gate";

// A straight gate along x, with the marble centre at y = 1.
const frame = {
  dx: 1,
  dz: 0,
  pivots: [0, 0.14, 0.28].map((x) => ({ x, y: 1 + PENDULUM.length + PENDULUM.bottom, z: 0 })),
};

describe("M09 gate monitor", () => {
  it("distinguishes clear, grazing and blocked crossings at each pendulum", () => {
    for (const pivot of frame.pivots) {
      for (const [offset, expected] of [
        [CONTACT + 0.01, "gapCrossings"],
        [CONTACT / 2, "grazedCrossings"],
        [0, "blockedCrossings"],
      ] as const) {
        const monitor = new GateMonitor(frame);
        for (const delta of [-0.001, 0.001]) {
          monitor.update([{ id: 0, position: { x: pivot.x + delta, y: 1, z: 0 }, speed: 0.4 }], [offset, offset, offset], () => {});
        }
        expect(monitor.report()).toEqual({ gapCrossings: 0, grazedCrossings: 0, blockedCrossings: 0, waits: 0, [expected]: 1 });
      }
    }
  });

  it("counts a waiting marble once until it passes, and clears its state on reset", () => {
    const monitor = new GateMonitor(frame);
    let sounds = 0;
    const update = (x: number, speed: number, tip: number): void => {
      monitor.update([{ id: 0, position: { x, y: 1, z: 0 }, speed }], [tip, tip, tip], () => {
        sounds++;
      });
    };
    update(-0.02, 0, 0);
    update(-0.02, 0, 0);
    expect(monitor.report().waits).toBe(1);
    expect(sounds).toBe(1);
    update(0.001, 0.4, PENDULUM.amplitude);
    expect(monitor.report().gapCrossings).toBe(1);
    monitor.reset();
    expect(monitor.report()).toEqual({ gapCrossings: 0, grazedCrossings: 0, blockedCrossings: 0, waits: 0 });
    update(-0.02, 0, 0);
    expect(monitor.report().waits).toBe(1);
    expect(sounds).toBe(2);
  });

  it("ignores crossings and apparent waits above or below the gate rail", () => {
    for (const y of [1 - 3 * MARBLE.radius, 1 + 3 * MARBLE.radius]) {
      const monitor = new GateMonitor(frame);
      let sounds = 0;
      for (const x of [-0.02, 0.001, 0.12, 0.141, 0.26, 0.281]) {
        monitor.update([{ id: 0, position: { x, y, z: 0 }, speed: 0 }], [0, 0, 0], () => {
          sounds++;
        });
      }
      expect(monitor.report()).toEqual({ gapCrossings: 0, grazedCrossings: 0, blockedCrossings: 0, waits: 0 });
      expect(sounds).toBe(0);
    }
  });
});
