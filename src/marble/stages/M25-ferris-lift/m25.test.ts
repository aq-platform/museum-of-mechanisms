// @vitest-environment happy-dom
import type { RigidBody } from "@dimforge/rapier3d-deterministic-compat";
import { ShapeType } from "@dimforge/rapier3d-deterministic-compat";
import { InstancedMesh, Mesh } from "three";
import type { Material, Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { fillerStrings } from "../../../../tests/fixtures/filler";
import { NullBackend } from "../../../audio/null-backend";
import { IMPULSE_PRESETS } from "../../../audio/types";
import { MATERIAL_KINDS } from "../../../core/materials";
import { PORT_SPEED } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import type { Headless } from "../../harness";
import { stageLayout } from "../../layout";
import { validateStages } from "../../validate";
import * as strings from "../../../strings/M25";
import { stage } from "./index";
import { feederStage } from "./test-feeder";

const layout = stageLayout("M25");

/** M25 must meet the layout's worst-case transit budget, including queuing. */
const TRANSIT_LIMIT = layout.worstCase;
const machines: Headless[] = [];
afterEach(() => {
  for (const h of machines.splice(0)) h.machine.physics.free();
});

// Rear magazine slots have farther to roll. Measure that extra approach time
// without M25, then advance their pins so arrivals at M25 are actually 2 s apart.
let releaseAdvances: Promise<number[]> | undefined;
async function calibrateFeeder(): Promise<number[]> {
  const h = await createHeadlessMachine({ stages: [feederStage(layout.arrival.spacing)], strings: fillerStrings(["M30"]) });
  try {
    h.rt.sim.run(30);
    const arrivals = h.machine.passes().filter((p) => p.stage === "M30");
    expect(arrivals).toHaveLength(11);
    const first = arrivals[0]!.time;
    return arrivals.map((p, j) => p.time - first - j * layout.arrival.spacing);
  } finally {
    h.machine.physics.free();
  }
}

const words = (text: string): number => text.split(/\s+/).filter((w) => w.length > 0).length;

/** M25 and the test feeder that sends it eleven marbles, `interval` seconds apart. */
async function lift(interval: number, extra: { search?: string; audioBackend?: NullBackend } = {}): Promise<Headless> {
  const advances = await (releaseAdvances ??= calibrateFeeder());
  const h = await createHeadlessMachine({
    stages: [stage, feederStage(interval, advances)],
    strings: { "../strings/M25.ts": strings, ...fillerStrings(["M30"]) },
    search: "?seed=5",
    ...extra,
  });
  machines.push(h);
  return h;
}

/** How long each marble took between M25's entry and its exit port, in the order they left. */
function transits(h: Headless): number[] {
  const passes = h.machine.passes();
  return passes
    .filter((p) => p.stage === "M25")
    .map((exit) => exit.time - (passes.find((p) => p.stage === "M30" && p.marble === exit.marble)?.time ?? Infinity));
}

/** Runs until `count` marbles have left M25 or `limit` seconds have passed. */
function runUntilPassed(h: Headless, count: number, limit: number): void {
  while (h.machine.stats().passCounts["M25"] !== undefined && (h.machine.stats().passCounts["M25"] as number) < count && h.rt.sim.time < limit) {
    h.rt.sim.run(1);
  }
}

describe("M25 conformance to the stage contract", () => {
  it("has the ports, volumes and plate that the layout gives it, and none of the holds that only other stages have", () => {
    expect(stage.id).toBe("M25");
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(stage.holdZones).toBeUndefined();
    expect(stage.initialMarbles).toBeUndefined();
    expect(() => {
      validateStages([stage]);
    }).not.toThrow();
  });

  it("has a name, a 40-80 word placard and a one-line summary in English and Spanish (R01, R14, R28)", () => {
    expect(Object.keys(strings.en).sort()).toEqual(Object.keys(strings.es).sort());
    for (const table of [strings.en, strings.es]) {
      expect(table.name.length).toBeGreaterThan(0);
      expect(words(table.placard)).toBeGreaterThanOrEqual(40);
      expect(words(table.placard)).toBeLessThanOrEqual(80);
      expect(table.summary.length).toBeGreaterThan(0);
      expect(table.summary).not.toContain("\n");
    }
    expect(strings.es.placard).not.toBe(strings.en.placard);
    expect(strings.en.name).toBe("Ferris lift");
  });

  it("names the stage on its placard and gives the framework a sound for the pass (R01, R07)", async () => {
    const h = await lift(2);
    expect(h.rt.strings.get("M25", "name")).toBe("Ferris lift");
    h.rt.strings.setLang("es");
    expect(h.rt.strings.get("M25", "placard")).toBe(strings.es.placard);
    expect(IMPULSE_PRESETS).toContain(stage.sound.pass.preset);
  });

  it("makes its own sound: a whirr while the wheel turns, a clank when it stops and a bell for each marble (R07)", async () => {
    const backend = new NullBackend();
    const h = await lift(2, { audioBackend: backend });
    for (let t = 0; t < 30; t++) {
      h.rt.sim.run(1);
      h.rt.registry.syncAll(() => true, true);
    }
    const presets = new Set(backend.events.flatMap((e) => (e.type === "impulse" ? [e.voice.preset] : [])));
    expect(presets.has("clank")).toBe(true);
    expect(presets.has("bell")).toBe(true);
    expect(backend.events.some((e) => e.type === "loopStart" && e.preset === "whir")).toBe(true);
    const gains = backend.events.flatMap((e) => (e.type === "loopUpdate" ? [e.params.gain] : []));
    expect(Math.max(...gains)).toBeGreaterThan(0);
    expect(gains[gains.length - 1] ?? 0).toBeGreaterThanOrEqual(0);
  });

  it("is silent while paused (R07)", async () => {
    const backend = new NullBackend();
    const h = await lift(2, { audioBackend: backend });
    h.rt.sim.run(8);
    h.rt.registry.setPaused("M25", true);
    h.rt.registry.syncAll(() => true, true);
    const last = backend.events.filter((e) => e.type === "loopUpdate").pop();
    expect(last?.type === "loopUpdate" ? last.params.gain : 0).toBe(0);
  });

  it("parks moving carriers while paused and resumes their drive", async () => {
    const h = await lift(2);
    while (h.rt.registry.metrics("M25")["moving"] !== true && h.rt.sim.time < 15) h.rt.sim.stepN(1);
    expect(h.rt.registry.metrics("M25")["moving"]).toBe(true);
    h.rt.sim.run(0.2);
    const bodies: RigidBody[] = [];
    h.machine.physics.forEachRigidBody((body) => {
      if (body.isDynamic() && body.numColliders() > 1) bodies.push(body);
    });
    expect(bodies).toHaveLength(4);
    const before = bodies.map((body) => body.translation());
    h.rt.registry.setPaused("M25", true);
    h.rt.sim.run(1);
    bodies.forEach((body, i) => expect(body.translation()).toEqual(before[i]));
    h.rt.registry.setPaused("M25", false);
    h.rt.sim.stepN(1);
    expect(bodies.every((body) => body.isDynamic())).toBe(true);
    expect(bodies.some((body, i) => body.translation().y !== before[i]!.y)).toBe(true);
  });

  it("is built of the shared brass, steel, wood and glass, and every solid part casts a shadow (R16, R17)", async () => {
    const h = await lift(2);
    const root = h.rt.scene.getObjectByName("M25") as Object3D;
    expect(root).toBeDefined();
    const shared = new Set<Material>(MATERIAL_KINDS.map((k) => h.rt.materials.get(k)));
    const parts: Mesh[] = [];
    root.traverse((o) => {
      if (o instanceof Mesh || o instanceof InstancedMesh) parts.push(o);
    });
    expect(parts.length).toBeGreaterThan(30);
    for (const m of parts) {
      expect(shared.has(m.material as Material), `${m.name || m.geometry.type} has a shared material`).toBe(true);
      expect(m.castShadow, `${m.name || m.geometry.type} casts a shadow`).toBe(true);
    }
    const kinds = new Set(parts.map((m) => (m.material as Material).name));
    expect(kinds.size).toBeGreaterThanOrEqual(3);
  });

  it("is still operating after a long run, and moves its parts to the meshes without throwing", async () => {
    const h = await lift(2);
    h.rt.sim.run(20);
    h.rt.registry.syncAll(() => true, true);
    expect(h.rt.registry.isOperating("M25")).toBe(true);
    expect(h.rt.registry.metrics("M25")["turns"]).toBeGreaterThan(0);
  });
});

describe("M25 with marbles", () => {
  it("passes eleven marbles sent one after another as fast as the layout allows, none lost or stuck, within the port speeds", async () => {
    const h = await lift(layout.arrival.spacing);
    runUntilPassed(h, 11, 120);
    const stats = h.machine.stats();
    expect(stats.passCounts["M25"]).toBe(11);
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    for (const p of h.machine.passes().filter((q) => q.stage === "M25" || q.stage === "M30")) {
      expect(p.speed).toBeGreaterThanOrEqual(PORT_SPEED.min);
      expect(p.speed).toBeLessThanOrEqual(PORT_SPEED.max);
    }
    const times = transits(h);
    expect(times).toHaveLength(11);
    for (const t of times) expect(t).toBeLessThanOrEqual(TRANSIT_LIMIT);
    // The marbles arrive as the layout says they may: its worst case is one every `spacing` seconds.
    const arrivals = h.machine.passes().filter((p) => p.stage === "M30").map((p) => p.time);
    for (let i = 1; i < arrivals.length; i++) expect((arrivals[i] as number) - (arrivals[i - 1] as number)).toBeCloseTo(layout.arrival.spacing, 1);
  });

  it("carries a marble that comes alone up to the top and out, and does so again for the next", async () => {
    const h = await lift(20);
    runUntilPassed(h, 2, 90);
    expect(h.machine.stats().passCounts["M25"]).toBe(2);
    expect(h.machine.stats().lost).toEqual([]);
    expect(h.machine.stats().stuckEvents).toEqual([]);
    for (const t of transits(h)) expect(t).toBeLessThanOrEqual(layout.budget);
  });

  it("sends at least 50 marbles through in the worst-case pattern, round after round, with none lost or stuck, in under 30 s", async () => {
    const started = performance.now();
    const h = await lift(layout.arrival.spacing);
    let passed = 0;
    const heights = new Map<number, { min: number; max: number }>();
    h.rt.sim.afterStep.on(() => {
      for (const m of h.machine.marbles()) {
        if (m.stage !== "M25") continue;
        const span = heights.get(m.id) ?? { min: Infinity, max: -Infinity };
        span.min = Math.min(span.min, m.position.y);
        span.max = Math.max(span.max, m.position.y);
        heights.set(m.id, span);
      }
    });
    for (let round = 0; round < 5; round++) {
      runUntilPassed(h, 11, 120);
      const stats = h.machine.stats();
      expect(stats.passCounts["M25"], `round ${round}`).toBe(11);
      expect(stats.lost, `round ${round}`).toEqual([]);
      expect(stats.stuckEvents, `round ${round}`).toEqual([]);
      expect(stats.portViolations, `round ${round}`).toEqual([]);
      expect(Math.max(...transits(h)), `round ${round}`).toBeLessThanOrEqual(TRANSIT_LIMIT);
      const arrivals = h.machine.passes().filter((p) => p.stage === "M30");
      for (let i = 1; i < arrivals.length; i++) {
        expect(arrivals[i]!.time - arrivals[i - 1]!.time).toBeCloseTo(layout.arrival.spacing, 1);
      }
      for (const exit of h.machine.passes().filter((p) => p.stage === "M25")) {
        const span = heights.get(exit.marble)!;
        expect(span.max - span.min, `marble ${exit.marble} rises at least 2 m`).toBeGreaterThanOrEqual(2);
      }
      let marblesWithCcd = 0;
      h.machine.physics.forEachRigidBody((body) => {
        if (body.numColliders() === 1 && body.collider(0).shapeType() === ShapeType.Ball) {
          expect(body.isCcdEnabled()).toBe(true);
          marblesWithCcd++;
        }
      });
      expect(marblesWithCcd).toBe(11);
      passed += stats.passCounts["M25"] as number;
      heights.clear();
      // Reset all (R22) puts the wheel and the marbles back where they began.
      h.rt.resetAll();
      expect(h.rt.registry.metrics("M25")["turns"]).toBe(0);
      expect(h.machine.stats().passCounts["M25"]).toBe(0);
    }
    expect(passed).toBeGreaterThanOrEqual(50);
    expect(performance.now() - started).toBeLessThan(30_000);
  });

  it("is deterministic: the same seed gives the same run", async () => {
    const run = async (search: string): Promise<string> => {
      const h = await lift(2, { search });
      h.rt.sim.run(30);
      return JSON.stringify([h.machine.marbles(), h.machine.passes()]);
    };
    expect(await run("?seed=5")).toBe(await run("?seed=5"));
  });
});
