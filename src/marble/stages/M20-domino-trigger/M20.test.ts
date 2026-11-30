// @vitest-environment happy-dom
import { InstancedMesh, Mesh } from "three";
import type { Object3D } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import { fillerStrings } from "../../../../tests/fixtures/filler";
import * as ui from "../../../strings/ui";
import * as strings from "../../../strings/M20";
import { PORT_SPEED } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import type { Headless } from "../../harness";
import type { MarbleHandle, StageDefinition } from "../../types";
import { stageLayout } from "../../layout";
import { MarbleMachine } from "../../machine";
import { loadRapier } from "../../rapier";
import { validateStages } from "../../validate";
import { DOMINO, ENTRY_GATE, METER_GATE } from "./plan";
import { rig } from "./rig";
import type { Feed } from "./rig";
import { stage } from "./index";

const layout = stageLayout("M20");

/** The layout's worst case for M20: single marbles, `spacing` seconds apart. */
const WORST: Feed = { interval: layout.arrival.spacing, slope: 0.2 };
const MARBLES = 11;

afterEach(() => {
  vi.restoreAllMocks();
});

const stringModules = (): Record<string, unknown> => ({ ...fillerStrings(["M26", "M30"]), "../strings/M20.ts": strings });

async function build(feed: Feed, backend?: NullBackend): Promise<Headless> {
  return createHeadlessMachine({ search: "?seed=42", stages: rig(stage, feed), strings: stringModules(), ...(backend === undefined ? {} : { audioBackend: backend }) });
}

interface Round {
  readonly passes: number;
  readonly transits: number[];
  readonly speeds: number[];
  /** Metrics seen each time the hold gate began to open: how many dominoes lay down. */
  readonly downAtRelease: number[];
  readonly lost: readonly number[];
  readonly stuck: number;
  readonly m20Violations: number;
  readonly finalPhase: unknown;
  readonly finalDown: unknown;
  readonly gatesClosed: boolean;
  readonly time: number;
  /** The most marbles in the stage at once. */
  readonly mostInside: number;
}

/** Runs the rig until every marble has passed M20 (or `limit` seconds), then lets the stage rest for `rest` seconds. */
function runRound(h: Headless, limit = 45, rest = 1): Round {
  const downAtRelease: number[] = [];
  const entered = new Map<number, number>();
  const transits: number[] = [];
  const seenExit = new Set<string>();
  const last = new Map<number, number>();
  let holdWasOpen = false;
  let mostInside = 0;
  const sim = h.rt.sim;
  let counted = 0;
  const step = (): void => {
    sim.stepN(1);
    const t = sim.time;
    const marbles = h.machine.marbles();
    for (const m of marbles) {
      const x = m.position.x;
      const before = last.get(m.id);
      last.set(m.id, x);
      if (before !== undefined && before < layout.entry.position.x && x >= layout.entry.position.x && Math.abs(m.position.z - layout.entry.position.z) < 0.05 && !entered.has(m.id)) {
        entered.set(m.id, t);
      }
    }
    mostInside = Math.max(mostInside, marbles.filter((m) => m.stage === "M20").length);
    const metrics = h.rt.registry.metrics("M20");
    const open = (metrics["holdGateOpen"] as number) > 0;
    if (open && !holdWasOpen) downAtRelease.push(metrics["dominoesDown"] as number);
    holdWasOpen = open;
    const total = h.machine.passCount("M20");
    if (total !== counted) {
      counted = total;
      for (const p of h.machine.passes()) {
        const key = `${p.stage}:${p.marble}:${p.time}`;
        if (p.stage === "M20" && !seenExit.has(key)) {
          seenExit.add(key);
          const from = entered.get(p.marble);
          if (from !== undefined) transits.push(p.time - from);
          entered.delete(p.marble);
        }
      }
    }
  };
  while (sim.time < limit && h.machine.passCount("M20") < MARBLES) step();
  const until = sim.time + rest;
  while (sim.time < until) step();
  const stats = h.machine.stats();
  const metrics = h.rt.registry.metrics("M20");
  const mine = h.machine.passes().filter((p) => p.stage === "M20");
  return {
    passes: stats.passCounts["M20"] as number,
    transits,
    speeds: mine.map((p) => p.speed),
    downAtRelease,
    lost: stats.lost,
    stuck: stats.stuckEvents.length,
    m20Violations: stats.portViolations.filter((p) => p.stage === "M20").length,
    finalPhase: metrics["phase"],
    finalDown: metrics["dominoesDown"],
    gatesClosed: metrics["entryGateOpen"] === 0 && metrics["holdGateOpen"] === 0 && metrics["meterGateOpen"] === 0,
    time: sim.time,
    mostInside,
  };
}

describe("M20 Domino trigger: the stage", () => {
  it("takes its ports and volume from the layout, and agrees with its neighbours' ports", () => {
    expect(stage.id).toBe("M20");
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(stage.holdZones).toBeUndefined();
    expect(stage.initialMarbles).toBeUndefined();
    expect(() => {
      validateStages(rig(stage, WORST));
    }).not.toThrow();
  });

  it("has a row of twenty dominoes", () => {
    expect(DOMINO.count).toBe(20);
  });

  it.each([-1, 1])("ignores marbles %s metre away vertically when sensing gates", async (height) => {
    const remote = [ENTRY_GATE, METER_GATE].map((gate, id): MarbleHandle => ({
      id: 100 + id,
      body: {
        translation: () => ({
          x: gate.at.x - 0.02 * Math.cos(gate.heading),
          y: gate.at.y + height,
          z: gate.at.z - 0.02 * Math.sin(gate.heading),
        }),
        linvel: () => ({ x: 0, y: 0, z: 0 }),
      } as MarbleHandle["body"],
    }));
    const sensed: StageDefinition = {
      ...stage,
      create: (ctx) => stage.create({ ...ctx, marbles: () => [...ctx.marbles(), ...remote] }),
    };
    const h = await createHeadlessMachine({ stages: rig(sensed, WORST), strings: stringModules() });
    h.rt.sim.run(0.25);
    expect(h.rt.registry.metrics("M20")).toMatchObject({ entryGateOpen: 0, holdGateOpen: 0, meterGateOpen: 0 });
  });

  it("passes at least 50 marbles in the worst arrival pattern of the layout, losing and jamming none, within its time budget", { timeout: 30_000 }, async () => {
    expect(layout.arrival).toMatchObject({ pattern: "single", group: 1 });
    const started = performance.now();
    const h = await build(WORST);
    let total = 0;
    const transits: number[] = [];
    for (let round = 0; round < 5; round++) {
      if (round > 0) h.rt.sim.resetAll();
      const r = runRound(h);
      expect(r.passes, `round ${round}`).toBe(MARBLES);
      expect(r.lost, `round ${round} lost`).toEqual([]);
      expect(r.stuck, `round ${round} stuck`).toBe(0);
      expect(r.m20Violations, `round ${round} port speeds`).toBe(0);
      expect(r.mostInside, `round ${round} marbles inside`).toBeLessThanOrEqual(layout.capacity);
      for (const v of r.speeds) {
        expect(v).toBeGreaterThanOrEqual(PORT_SPEED.min);
        expect(v).toBeLessThanOrEqual(PORT_SPEED.max);
      }
      // Every marble needs its own completed row, and every transit must be timed.
      expect(r.downAtRelease.length, `round ${round} releases`).toBe(MARBLES);
      expect(r.transits.length, `round ${round} timed transits`).toBe(MARBLES);
      for (const d of r.downAtRelease) expect(d).toBe(DOMINO.count);
      total += r.passes;
      transits.push(...r.transits);
    }
    expect(total).toBeGreaterThanOrEqual(50);
    expect(transits.length).toBeGreaterThanOrEqual(50);
    expect(Math.max(...transits)).toBeLessThanOrEqual(layout.worstCase);
    const mean = transits.reduce((a, b) => a + b, 0) / transits.length;
    expect(mean).toBeLessThanOrEqual(layout.budget);
    // Fast-forwarded, not real time.
    expect(performance.now() - started).toBeLessThan(30_000);
  });

  it("stands the row up again and shuts every gate before it needs them (it resets itself)", async () => {
    const h = await build({ interval: 5, slope: 0.2 });
    const r = runRound(h, 80, 3);
    expect(r.passes).toBe(MARBLES);
    expect(r.finalPhase).toBe("ready");
    expect(r.finalDown).toBe(0);
    expect(r.gatesClosed).toBe(true);
  });

  it.each([
    ["at the slow end of", 0.14, 0.28, 0.55],
    ["right up to the fast end of", 0.3, 0.4, 0.8],
  ])("takes marbles that arrive %s the port speed range", async (_label, slope, slowest, fastest) => {
    const h = await build({ interval: 3, slope });
    const r = runRound(h, 60, 1);
    const arrivals = h.machine.passes().filter((p) => p.stage === "M30").map((p) => p.speed);
    expect(Math.min(...arrivals)).toBeGreaterThanOrEqual(slowest - 0.1);
    expect(Math.max(...arrivals)).toBeGreaterThanOrEqual(fastest - 0.1);
    expect(Math.max(...arrivals)).toBeLessThanOrEqual(PORT_SPEED.max);
    expect(r.passes).toBe(MARBLES);
    expect(r.lost).toEqual([]);
    expect(r.stuck).toBe(0);
    expect(r.m20Violations).toBe(0);
  });

  it("is the same run for the same seed, and again after Reset all", async () => {
    const run = async (): Promise<string> => {
      const h = await build(WORST);
      h.rt.sim.run(12);
      return JSON.stringify([h.machine.marbles().map((m) => [m.position.x, m.position.y, m.position.z]), h.rt.registry.metrics("M20")]);
    };
    expect(await run()).toBe(await run());
    const h = await build(WORST);
    h.rt.sim.run(12);
    const first = JSON.stringify(h.machine.marbles().map((m) => [m.position.x, m.position.y, m.position.z]));
    h.rt.sim.resetAll();
    h.rt.sim.run(12);
    expect(JSON.stringify(h.machine.marbles().map((m) => [m.position.x, m.position.y, m.position.z]))).toBe(first);
  });

  it("makes its own sound: a tick as each domino leans over and a clank when the gate opens (R07)", async () => {
    const backend = new NullBackend();
    const h = await build({ interval: 5, slope: 0.2 }, backend);
    h.rt.sim.run(15);
    const voices = backend.events.flatMap((e) => (e.type === "impulse" ? [e.voice] : []));
    expect(voices.filter((v) => v.preset === "tick").length).toBeGreaterThanOrEqual(DOMINO.count);
    expect(voices.some((v) => v.preset === "clank")).toBe(true);
    expect(new Set(voices.filter((v) => v.preset === "tick").map((v) => v.pitch)).size).toBeGreaterThan(5);
    expect(stage.sound.pass.preset).toBe("clank");
  });

  it("stops moving when paused or not operating like any other stage, without stopping the others", async () => {
    const h = await build(WORST);
    h.rt.registry.setPaused("M20", true);
    h.rt.sim.run(8);
    expect(h.rt.registry.metrics("M20")["phase"]).toBe("ready");
    expect(h.rt.registry.isOperating("M30")).toBe(true);
  });
});

describe("M20 Domino trigger: the placard, the sound and the materials (R01, R07, R14, R16, R17)", () => {
  function stubCanvas(): string[] {
    const drawn: string[] = [];
    const context = {
      font: "",
      fillStyle: "",
      textAlign: "left",
      textBaseline: "top",
      measureText: (s: string) => ({ width: s.length * 10 }),
      clearRect: () => undefined,
      fillRect: () => undefined,
      fillText: (s: string) => drawn.push(s),
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
    return drawn;
  }

  const words = (text: string): number => text.split(/\s+/).filter((w) => w.length > 0).length;

  it("keeps English and Spanish text under the same keys, with a placard of 40 to 80 words and a one-line summary", () => {
    expect(Object.keys(strings.en).sort()).toEqual(Object.keys(strings.es).sort());
    for (const table of [strings.en, strings.es]) {
      expect(words(table.placard)).toBeGreaterThanOrEqual(40);
      expect(words(table.placard)).toBeLessThanOrEqual(80);
      expect(table.name.length).toBeGreaterThan(0);
      expect(table.summary.length).toBeGreaterThan(0);
      expect(table.summary).not.toContain("\n");
    }
  });

  it("hangs a brass number plate, the placard and a pass counter, in both languages", async () => {
    const drawn = stubCanvas();
    const rt = createRuntime({ search: "", stringModules: { ...stringModules(), "../strings/ui.ts": ui }, uiRoot: document.createElement("div") });
    new MarbleMachine(rt, await loadRapier(), rig(stage, WORST), { plates: true });
    expect(rt.scene.getObjectByName("M20 plate")).toBeDefined();
    expect(drawn).toContain("M20");
    expect(drawn.some((s) => s.includes(strings.en.name))).toBe(true);
    expect(drawn.some((s) => s.includes("dominoes"))).toBe(true);
    rt.strings.setLang("es");
    expect(drawn.some((s) => s.includes(strings.es.name))).toBe(true);
    expect(drawn.some((s) => s.includes("fichas de dominó"))).toBe(true);
  });

  it("builds every mesh from the shared brass, steel and wood, and every one casts a shadow", async () => {
    const h = await build(WORST);
    const group = h.rt.scene.getObjectByName("M20");
    expect(group).toBeDefined();
    const shared = new Set<unknown>(["brass", "steel", "wood", "glass"].map((k) => h.rt.materials.get(k as "brass")));
    const used = new Set<string>();
    const meshes: Object3D[] = [];
    group?.traverse((o) => {
      if (o instanceof Mesh || o instanceof InstancedMesh) meshes.push(o);
    });
    expect(meshes.length).toBeGreaterThan(20);
    for (const o of meshes) {
      const mesh = o as Mesh;
      expect(shared.has(mesh.material), `${mesh.name || mesh.type} uses a shared material`).toBe(true);
      expect(mesh.castShadow, `${mesh.name || mesh.type} casts a shadow`).toBe(true);
      used.add((mesh.material as { name: string }).name);
    }
    expect([...used].sort()).toEqual(["brass", "steel", "wood"]);
  });
});
