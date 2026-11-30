// @vitest-environment happy-dom
import type { RigidBody } from "@dimforge/rapier3d-deterministic-compat";
import { InstancedMesh, Mesh } from "three";
import { describe, expect, it } from "vitest";
import * as m04 from "../../../strings/M04";
import * as ui from "../../../strings/ui";
import { PORT_SPEED } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import { stageLayout } from "../../layout";
import { validateStages } from "../../validate";
import { BAR_COUNT, SCALE, bars } from "./track";
import { stage } from "./index";
import { loopStages, loopStrings } from "./loop.fixture";

/**
 * M04 Xylophone stairs, run in the test-only loop of `loop.fixture.ts` (the real stage plus fillers that carry marbles from
 * its exit round the machine and back to its entry). Passes when the marble strikes eight bars in order (spec section 5).
 */

const layout = stageLayout("M04");
const strings = { "../strings/M04.ts": m04, "../strings/ui.ts": ui };
const machine = (search = "?seed=4") => createHeadlessMachine({ stages: loopStages(), strings: loopStrings(strings), search });

/** The marble bodies of a machine's physics world. */
function marbleBodies(h: Awaited<ReturnType<typeof machine>>): RigidBody[] {
  const found: RigidBody[] = [];
  h.machine.physics.forEachRigidBody((body) => {
    if (body.isDynamic()) found.push(body);
  });
  return found;
}

function stats(h: Awaited<ReturnType<typeof machine>>) {
  const m = h.rt.registry.metrics("M04");
  return {
    passes: h.machine.passCount("M04"),
    lost: h.machine.stats().lost,
    stuck: h.machine.stats().stuckEvents,
    violations: h.machine.stats().portViolations,
    scales: m["scales"] as number,
    orderViolations: m["orderViolations"] as number,
    strikes: m["strikes"] as number[],
  };
}

/** Seconds each marble took from the entry port of M04 (the exit of M30, which feeds it in the loop) to its exit port. */
function transits(h: Awaited<ReturnType<typeof machine>>): number[] {
  const passes = h.machine.passes();
  return passes
    .filter((p) => p.stage === "M04")
    .flatMap((out) => {
      const entered = passes.filter((p) => p.stage === "M30" && p.marble === out.marble && p.time < out.time).at(-1);
      return entered === undefined ? [] : [out.time - entered.time];
    });
}

describe("M04 Xylophone stairs", () => {
  it("is a stage whose ports and volume are the plan's (R01 plate, R07 sound, R14 strings)", () => {
    expect(stage.id).toBe("M04");
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(stage.holdZones).toBeUndefined();
    expect(stage.initialMarbles).toBeUndefined();
    expect(stage.sound.pass.preset).toBe("tick");
    expect(() => {
      validateStages(loopStages());
    }).not.toThrow();
    expect(Object.keys(m04.en).sort()).toEqual(["name", "placard", "summary"]);
    expect(Object.keys(m04.es).sort()).toEqual(["name", "placard", "summary"]);
  });

  it("has eight bars that shorten as the pitch rises, tuned to a major scale", () => {
    const list = bars();
    expect(list).toHaveLength(BAR_COUNT);
    expect(SCALE).toHaveLength(BAR_COUNT);
    for (let i = 1; i < BAR_COUNT; i++) {
      expect(SCALE[i]).toBeGreaterThan(SCALE[i - 1] as number);
      expect((list[i] as { length: number }).length).toBeLessThan((list[i - 1] as { length: number }).length);
      // A bar's frequency goes with the inverse square of its length, so the lengths give back the scale.
      expect(((list[0] as { length: number }).length / (list[i] as { length: number }).length) ** 2).toBeCloseTo(SCALE[i] as number, 6);
    }
    // Each bar is lower than the one before, so the marble only ever falls from bar to bar.
    for (let i = 1; i < BAR_COUNT; i++) expect((list[i] as { top: { y: number } }).top.y).toBeLessThan((list[i - 1] as { top: { y: number } }).top.y);
  });

  it("is built from the museum's brass, wood and steel, and every mesh casts a shadow (R16, R17)", async () => {
    const h = await machine();
    const group = h.rt.scene.getObjectByName("M04");
    expect(group).toBeDefined();
    const meshes: Mesh[] = [];
    group?.traverse((o) => {
      if (o instanceof Mesh || o instanceof InstancedMesh) meshes.push(o);
    });
    expect(meshes.length).toBeGreaterThan(20);
    const allowed = new Set(["brass", "wood", "steel"].map((k) => h.rt.materials.get(k as "brass")));
    for (const mesh of meshes) {
      expect(allowed.has(mesh.material as never), "a museum material").toBe(true);
      expect(mesh.castShadow).toBe(true);
    }
  });

  it("passes 50 marbles in order with the plan's arrival pattern, none lost or stuck, within its time budget", async () => {
    const h = await machine();
    let busiest = 0;
    // The magazine lets a marble go every 5 s, so marbles reach the stage singly: run until 50 have passed.
    for (let t = 0; t < 360 && h.machine.passCount("M04") < 50; t += 5) {
      h.rt.sim.run(5);
      busiest = Math.max(busiest, h.machine.marbles().filter((m) => m.stage === "M04").length);
    }
    const s = stats(h);
    expect(s.passes).toBeGreaterThanOrEqual(50);
    expect(s.lost).toEqual([]);
    expect(s.stuck).toEqual([]);
    expect(s.violations).toEqual([]);
    expect(h.rt.registry.isOperating("M04")).toBe(true);

    // The pass condition: every marble struck all eight bars, in order, and none skipped one.
    expect(s.orderViolations).toBe(0);
    expect(s.scales).toBeGreaterThanOrEqual(s.passes);
    expect(s.scales).toBeLessThanOrEqual(s.passes + layout.capacity);
    for (const n of s.strikes) expect(n).toBeGreaterThanOrEqual(s.passes);

    // The arrival pattern of the plan: singles, at least the spacing apart (the magazine's releases jitter by 0.25 s).
    expect(layout.arrival.pattern).toBe("single");
    const entries = h.machine.passes().filter((p) => p.stage === "M30");
    const firstArrivals = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((id) => (entries.find((p) => p.marble === id) as { time: number }).time).sort((a, b) => a - b);
    for (let i = 1; i < firstArrivals.length; i++) {
      expect((firstArrivals[i] as number) - (firstArrivals[i - 1] as number)).toBeGreaterThan(layout.arrival.spacing - 0.6);
    }
    expect(busiest).toBeLessThanOrEqual(layout.capacity);

    // Time: each marble crosses within the plan's budget for the stage.
    const times = transits(h);
    expect(times.length).toBeGreaterThanOrEqual(50);
    expect(Math.max(...times)).toBeLessThanOrEqual(layout.budget);
    expect(h.rt.sim.time).toBeGreaterThan(0);
  });

  it("takes a marble at either end of the port speed range, and leaves it inside the range", async () => {
    const h = await machine();
    const entry = layout.entry.position;
    const speeds = [PORT_SPEED.min, PORT_SPEED.max, 0.45, PORT_SPEED.max, PORT_SPEED.min, 0.65];
    const injected = new Set<number>();
    // Hand each marble that reaches the entry port a speed from the range, as the previous stage would.
    for (let step = 0; step < 150 * 120; step++) {
      h.rt.sim.stepN(1);
      for (const body of marbleBodies(h)) {
        const p = body.translation();
        if (injected.has(body.handle) || Math.abs(p.x - entry.x) > 0.03 || p.z > 0.06 || p.z < 0.03 || p.y < entry.y - 0.05) continue;
        const v = speeds[injected.size % speeds.length] as number;
        body.setLinvel({ x: 0, y: 0, z: -v }, true);
        body.setAngvel({ x: -v / 0.0138, y: 0, z: 0 }, true);
        injected.add(body.handle);
      }
    }
    const s = stats(h);
    expect(injected.size).toBeGreaterThanOrEqual(10);
    expect(s.lost).toEqual([]);
    expect(s.stuck).toEqual([]);
    expect(s.violations).toEqual([]);
    expect(s.orderViolations).toBe(0);
    expect(s.scales).toBeGreaterThanOrEqual(s.passes);
    expect(Math.max(...transits(h))).toBeLessThanOrEqual(layout.worstCase);
  });

  it("returns to its starting state on Reset all and then runs the same way (R22)", async () => {
    const h = await machine();
    h.rt.sim.run(40);
    const first = stats(h);
    expect(first.passes).toBeGreaterThan(3);
    h.rt.resetAll();
    expect(stats(h)).toMatchObject({ passes: 0, scales: 0, orderViolations: 0, strikes: new Array(BAR_COUNT).fill(0) });
    h.rt.sim.run(40);
    expect(stats(h)).toEqual(first);
  });
});
