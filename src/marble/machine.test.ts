// @vitest-environment happy-dom
import { Mesh } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fillerCircuit, fillerStage, fillerStrings } from "../../tests/fixtures/filler";
import { NullBackend } from "../audio/null-backend";
import { STAGES } from "../catalog";
import { installHook } from "../core/hook";
import { createRuntime } from "../core/runtime";
import { MAGAZINE_MARBLES, MARBLE_COUNT, SEATED_MARBLES } from "./constants";
import { createHeadlessMachine } from "./harness";
import { MarbleMachine } from "./machine";
import { loadRapier } from "./rapier";
import type { StageDefinition } from "./types";

afterEach(() => {
  vi.restoreAllMocks();
});

const snapshot = (h: Awaited<ReturnType<typeof createHeadlessMachine>>): string =>
  JSON.stringify([h.machine.marbles().map((m) => [m.position.x, m.position.y, m.position.z, m.stage]), h.machine.stats().passCounts]);

describe("marble machine", () => {
  it("creates twelve marbles at start: eleven in the M30 magazine and one seated in M13", async () => {
    const h = await createHeadlessMachine({ stages: fillerCircuit(), strings: fillerStrings() });
    const marbles = h.machine.marbles();
    expect(marbles).toHaveLength(MARBLE_COUNT);
    expect(marbles.filter((m) => m.stage === "M30")).toHaveLength(MAGAZINE_MARBLES);
    expect(marbles.filter((m) => m.stage === "M13")).toHaveLength(SEATED_MARBLES);
  });

  it("registers every stage, steps them on the fixed clock and exposes them through window.__museum", async () => {
    const h = await createHeadlessMachine({ stages: fillerCircuit(), strings: fillerStrings() });
    const hook = installHook(window, h.rt);
    expect(hook.marble.stages).toHaveLength(30);
    expect(STAGES.every((s) => h.rt.registry.isOperating(s.id))).toBe(true);
    h.rt.sim.run(20);
    expect(hook.marble.marbles).toHaveLength(12);
    expect(hook.marble.marbles.every((m) => m.stage !== null)).toBe(true);
    expect(hook.marble.lostCount).toBe(0);
    expect(hook.marble.stages.some((s) => s.passCount > 0)).toBe(true);
    expect(hook.marble.stages.find((s) => s.id === "M30")?.passCount).toBe(h.machine.laps());
  });

  it("transfers marbles from stage to stage and counts each pass once", async () => {
    const h = await createHeadlessMachine({ stages: fillerCircuit(), strings: fillerStrings() });
    h.rt.sim.run(60);
    const passes = h.machine.passes();
    const m11 = passes.filter((p) => p.marble === 11);
    // The lead marble of the magazine goes round: M30, M01, M02, ... in order.
    expect(m11.slice(0, 5).map((p) => p.stage)).toEqual(["M30", "M01", "M02", "M03", "M04"]);
    const counts = h.machine.stats().passCounts;
    for (const s of STAGES) expect(counts[s.id]).toBe(passes.filter((p) => p.stage === s.id).length);
  });

  it("never teleports a marble: it moves by less than a centimetre per step", async () => {
    const h = await createHeadlessMachine({ stages: fillerCircuit(), strings: fillerStrings() });
    let last = h.machine.marbles().map((m) => m.position);
    let worst = 0;
    for (let i = 0; i < 120 * 20; i++) {
      h.rt.sim.stepN(1);
      const now = h.machine.marbles().map((m) => m.position);
      now.forEach((p, j) => {
        const q = last[j] as (typeof now)[number];
        worst = Math.max(worst, Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z));
      });
      last = now;
    }
    expect(worst).toBeLessThan(0.01);
  });

  it("is deterministic: the same seed gives the same state, another seed does not", async () => {
    const run = async (search: string): Promise<string> => {
      const h = await createHeadlessMachine({ stages: fillerCircuit(), strings: fillerStrings(), search });
      h.rt.sim.run(40);
      return snapshot(h);
    };
    const a = await run("?seed=5");
    expect(await run("?seed=5")).toBe(a);
    expect(await run("?seed=6")).not.toBe(a);
  });

  it("steps the world on the fixed clock, so the time scale only changes how many steps a frame runs", async () => {
    const h = await createHeadlessMachine({ stages: fillerCircuit(), strings: fillerStrings() });
    h.rt.sim.setTimeScale(4);
    expect(h.rt.sim.advance(0.25)).toBe(120);
    expect(h.machine.stats().time).toBeCloseTo(1, 6);
    h.rt.sim.setTimeScale(0.25);
    h.rt.sim.advance(0.25);
    h.rt.sim.advance(0.25);
    expect(h.machine.stats().time).toBeCloseTo(1 + 15 / 120, 6);
  });

  it("Reset all rebuilds the world: marbles back where they began, counts zero, and the same run follows", async () => {
    const fresh = await createHeadlessMachine({ stages: fillerCircuit(), strings: fillerStrings(), search: "?seed=3" });
    const start = snapshot(fresh);
    fresh.rt.sim.run(30);
    const afterFirst = snapshot(fresh);
    expect(afterFirst).not.toBe(start);

    const before = fresh.machine.physics;
    fresh.rt.resetAll();
    expect(fresh.machine.physics).not.toBe(before);
    expect(snapshot(fresh)).toBe(start);
    expect(fresh.machine.stats().time).toBe(0);
    fresh.rt.sim.run(30);
    expect(snapshot(fresh)).toBe(afterFirst);
  });

  it("marks a stage whose step throws as not operating while the rest keep running", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = fillerStage("M05");
    const stages = fillerCircuit([
      {
        ...broken,
        create: (ctx) => {
          const instance = broken.create(ctx);
          return {
            ...instance,
            step: () => {
              throw new Error("jammed");
            },
          };
        },
      },
    ]);
    const h = await createHeadlessMachine({ stages, strings: fillerStrings() });
    h.rt.sim.run(5);
    expect(h.rt.registry.isOperating("M05")).toBe(false);
    expect(h.rt.registry.isOperating("M06")).toBe(true);
    expect(h.machine.stats().time).toBeCloseTo(5, 5);
  });

  it("counts a marble that leaves every stage volume as lost", async () => {
    const m30 = fillerStage("M30");
    const noRail: StageDefinition = { ...m30, create: (ctx) => ({ ...m30.create(ctx), build: () => undefined }) };
    const h = await createHeadlessMachine({ stages: [noRail], strings: fillerStrings(["M30"]) });
    const hook = installHook(window, h.rt);
    h.rt.sim.run(0.5);
    expect(hook.marble.lostCount).toBe(0);
    h.rt.sim.run(3);
    expect(hook.marble.lostCount).toBe(11);
  });

  it("lets marbles wait in a hold zone without calling them stuck", async () => {
    const h = await createHeadlessMachine({ stages: [fillerStage("M30")], strings: fillerStrings(["M30"]) });
    h.rt.sim.run(40);
    const waiting = h.machine.marbles().filter((m) => m.stage === "M30");
    expect(waiting.length).toBeGreaterThan(0);
    expect(h.machine.stats().stuckEvents).toEqual([]);
  });

  it("plays each stage's sound patch at its exit port when a marble passes", async () => {
    const backend = new NullBackend();
    const h = await createHeadlessMachine({ stages: fillerCircuit(), strings: fillerStrings(), audioBackend: backend });
    h.rt.sim.run(3);
    expect(h.machine.passes().length).toBeGreaterThan(0);
    expect(backend.events.some((e) => e.type === "impulse" && e.voice.preset === "tick")).toBe(true);
  });
});

describe("stage plates", () => {
  /** happy-dom has no 2D canvas, so this records what is drawn. */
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

  it("hangs a brass number plate, a placard and a pass counter on every stage, from its strings", async () => {
    const drawn = stubCanvas();
    const rt = createRuntime({ search: "", stringModules: fillerStrings(), uiRoot: document.createElement("div") });
    new MarbleMachine(rt, await loadRapier(), fillerCircuit(), { plates: true });
    const plate = rt.scene.getObjectByName("M05 plate");
    expect(plate).toBeDefined();
    expect(plate?.children.filter((c) => c instanceof Mesh)).toHaveLength(6);
    expect(drawn).toContain("M05");
    expect(drawn.some((s) => s.includes("Filler M05"))).toBe(true);
    expect(drawn.some((s) => s.includes("Marbles passed"))).toBe(true);
  });

  it("redraws the counter as passes accrue and the placard when the language changes", async () => {
    const drawn = stubCanvas();
    const rt = createRuntime({ search: "", stringModules: fillerStrings(), uiRoot: document.createElement("div") });
    new MarbleMachine(rt, await loadRapier(), fillerCircuit(), { plates: true });
    rt.sim.run(20);
    drawn.length = 0;
    rt.frames.emit({ dt: 0, frame: 1 });
    expect(drawn.some((s) => s.startsWith("Marbles passed"))).toBe(true);
    drawn.length = 0;
    rt.strings.setLang("es");
    expect(drawn.some((s) => s.includes("Relleno M05"))).toBe(true);
    expect(drawn.some((s) => s.startsWith("Canicas que han pasado"))).toBe(true);
  });
});
