// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { installHook } from "../../../core/hook";
import { PORT_SPEED } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import { stageLayout } from "../../layout";
import type { MarbleMachine } from "../../machine";
import { stage } from "./index";
import { FEED_INTERVAL, loopAroundM21, loopStrings } from "./test-loop";

const strings = import.meta.glob("../../../strings/*.ts", { eager: true });
const layout = stageLayout("M21");
const ROLL_RADIUS = 0.0102;

async function circuit(search = "?seed=7") {
  return createHeadlessMachine({ stages: loopAroundM21(stage), strings: { ...strings, ...loopStrings(["M21"]) }, search });
}

/** For each marble pass of M21's exit, the seconds since the same marble passed its entry (the exit of M20). */
function transits(machine: MarbleMachine): number[] {
  const passes = machine.passes();
  return passes
    .filter((p) => p.stage === "M21")
    .map((out) => {
      const into = passes.filter((p) => p.stage === "M20" && p.marble === out.marble && p.time < out.time).at(-1);
      return into === undefined ? Number.NaN : out.time - into.time;
    });
}

describe("M21 Catapult", () => {
  it("is built on the ports, volume and plan of the machine layout, with no hold zone and no marble of its own", () => {
    expect(stage.id).toBe("M21");
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(stage.holdZones).toBeUndefined();
    expect(stage.initialMarbles).toBeUndefined();
    expect(stage.sound.pass.preset).toBe("clank");
  });

  it("passes at least 50 marbles that arrive 2 s apart, losing and jamming none, and keeps each within its transit budget", async () => {
    expect(layout.arrival).toMatchObject({ pattern: "single", group: 1, spacing: 2 });
    const h = await circuit();
    h.rt.sim.run(230);

    const stats = h.machine.stats();
    expect(stats.passCounts["M21"]).toBeGreaterThanOrEqual(50);
    expect(stats.lost, JSON.stringify(h.machine.marbles().filter((m) => stats.lost.includes(m.id)))).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    expect(h.rt.registry.isOperating("M21")).toBe(true);

    // The marbles reach M21 about every 2 s, no slower than the plan's worst case.
    const arrivals = h.machine.passes().filter((p) => p.stage === "M20").map((p) => p.time);
    const gaps = arrivals.slice(1).map((t, i) => t - (arrivals[i] as number));
    expect(Math.min(...gaps.filter((g) => g > 0.5))).toBeLessThan(layout.arrival.spacing + 0.5);

    const times = transits(h.machine);
    expect(times.length).toBe(stats.passCounts["M21"]);
    expect(Math.max(...times)).toBeLessThanOrEqual(layout.budget);
    expect(Math.min(...times)).toBeGreaterThan(1);
    // The exit leaves inside the port standard, and always in the same way.
    const speeds = h.machine.passes().filter((p) => p.stage === "M21").map((p) => p.speed);
    expect(Math.min(...speeds)).toBeGreaterThanOrEqual(PORT_SPEED.min);
    expect(Math.max(...speeds)).toBeLessThanOrEqual(PORT_SPEED.max);
  }, 30_000);

  it("resets itself after each throw and again on Reset all, which gives the same run", async () => {
    const h = await circuit();
    const hook = installHook(window, h.rt);
    expect(h.rt.registry.metrics("M21")).toMatchObject({ armAngle: 0, throws: 0, gate: 0 });
    h.rt.sim.run(40);
    const run = h.rt.registry.metrics("M21");
    expect(run["throws"]).toBeGreaterThan(5);
    expect(hook.marble.stages.find((s) => s.id === "M21")?.passCount).toBe(h.machine.passCount("M21"));
    const count = h.machine.passCount("M21");
    const passes = h.machine.passes().filter((p) => p.stage === "M21").map((p) => p.time);

    h.rt.resetAll();
    expect(h.rt.registry.metrics("M21")).toMatchObject({ armAngle: 0, throws: 0, gate: 0 });
    expect(h.machine.passCount("M21")).toBe(0);
    h.rt.sim.run(40);
    expect(h.machine.passCount("M21")).toBe(count);
    expect(h.machine.passes().filter((p) => p.stage === "M21").map((p) => p.time)).toEqual(passes);
  }, 30_000);

  it.each([PORT_SPEED.min, PORT_SPEED.max])("takes marbles that arrive at %s m/s, an edge of the port standard", async (speed) => {
    const h = await circuit();
    const heading = layout.entry.heading;
    const crossed = new Set<number>();
    for (let i = 0; i < 120 * 70; i++) {
      h.rt.sim.stepN(1);
      for (const m of h.machine.marbles()) {
        const p = m.position;
        const along = (p.x - layout.entry.position.x) * Math.cos(heading) + (p.z - layout.entry.position.z) * Math.sin(heading);
        if (along > 0 && along < 0.02 && Math.abs(p.y - layout.entry.position.y) < 0.05 && !crossed.has(m.id)) {
          crossed.add(m.id);
          // A marble at the entry port is set rolling at exactly this speed.
          h.machine.physics.forEachRigidBody((b) => {
            const q = b.translation();
            if (b.isDynamic() && Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) < 1e-9) {
              b.setLinvel({ x: speed * Math.cos(heading), y: 0, z: speed * Math.sin(heading) }, true);
              // ...and turning as it would if it had rolled there: a marble on the standard rail rolls on a radius of about 1 cm.
              const spin = speed / ROLL_RADIUS;
              b.setAngvel({ x: spin * Math.sin(heading), y: 0, z: -spin * Math.cos(heading) }, true);
            }
          });
        }
      }
    }
    const stats = h.machine.stats();
    expect(stats.passCounts["M21"]).toBeGreaterThanOrEqual(9);
    expect(stats.lost, JSON.stringify(h.machine.marbles().filter((m) => stats.lost.includes(m.id)))).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(Math.max(...transits(h.machine))).toBeLessThanOrEqual(layout.worstCase);
    expect(FEED_INTERVAL).toBe(layout.arrival.spacing);
  }, 30_000);
});
