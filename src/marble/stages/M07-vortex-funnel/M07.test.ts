// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { InstancedMesh, Mesh } from "three";
import type { Object3D } from "three";
import { NullBackend } from "../../../audio/null-backend";
import { fillerStrings } from "../../../../tests/fixtures/filler";
import { PORT_SPEED } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import { stageLayout } from "../../layout";
import { validateStages } from "../../validate";
import { en, es } from "../../../strings/M07";
import { stage } from "./index";
import { rig } from "./test-rig";

const layout = stageLayout("M07");
const strings = import.meta.glob("../../../strings/*.ts", { eager: true });

/** The layout's worst case for M07: single marbles two seconds apart. */
const INTERVAL = layout.arrival.spacing;
/** How far the feeder's rail falls before the entry port, which sets the speed the marbles arrive at (about 0.3-0.65 m/s). */
const ENTRY_DROPS = [0.02, 0.03, 0.04, 0.15, 0.25] as const;
/** Time for the eleven marbles of a run to be released and cross the stage. */
const RUN_SECONDS = 11 * INTERVAL + layout.worstCase + 8;

interface Run {
  readonly passes: number;
  readonly lost: readonly number[];
  readonly stuck: number;
  /** Speeds at M07's exit port and at its entry port (the feeder's exit). */
  readonly exitSpeeds: readonly number[];
  readonly entrySpeeds: readonly number[];
  /** Seconds each marble spent between the entry port and the exit port. */
  readonly transits: readonly number[];
  readonly orbits: readonly number[];
  /** The most marbles in the stage at once. */
  readonly peak: number;
  readonly backend: NullBackend;
}

async function simulate(drop: number): Promise<Run> {
  const backend = new NullBackend();
  const h = await createHeadlessMachine({
    stages: rig(INTERVAL, drop),
    strings: { ...strings, ...fillerStrings(["M09", "M30"]) },
    audioBackend: backend,
  });
  let peak = 0;
  for (let t = 0; t < RUN_SECONDS; t += 0.25) {
    h.rt.sim.run(0.25);
    peak = Math.max(peak, h.machine.marbles().filter((m) => m.stage === "M07").length);
  }
  const stats = h.machine.stats();
  const passes = h.machine.passes();
  const entered = new Map(passes.filter((p) => p.stage === "M30").map((p) => [p.marble, p.time]));
  const crossed = passes.filter((p) => p.stage === "M07");
  return {
    passes: stats.passCounts["M07"] ?? 0,
    lost: stats.lost,
    stuck: stats.stuckEvents.length,
    exitSpeeds: crossed.map((p) => p.speed),
    entrySpeeds: passes.filter((p) => p.stage === "M30").map((p) => p.speed),
    transits: crossed.map((p) => p.time - (entered.get(p.marble) ?? Number.NaN)),
    orbits: h.rt.registry.metrics("M07")["orbits"] as readonly number[],
    peak,
    backend,
  };
}

let cached: Promise<Run[]> | undefined;
/** Eleven marbles at each entry speed, each run on a fresh machine: 55 marbles in all. */
const runs = (): Promise<Run[]> => (cached ??= Promise.all(ENTRY_DROPS.map(simulate)));

describe("M07 Vortex funnel", () => {
  it("sits on the ports and in the volumes the machine layout gives it (M07)", () => {
    expect(stage.id).toBe("M07");
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(stage.holdZones).toBeUndefined();
    expect(stage.initialMarbles).toBeUndefined();
    expect(() => validateStages([stage])).not.toThrow();
  });

  it("has a placard, a name and a one-line summary in English and Spanish (R01, R14)", () => {
    const words = (text: string): number => text.split(/\s+/).filter((w) => w !== "").length;
    for (const table of [en, es]) {
      expect(table.name.length).toBeGreaterThan(0);
      expect(words(table.placard)).toBeGreaterThanOrEqual(40);
      expect(words(table.placard)).toBeLessThanOrEqual(80);
      expect(table.summary.length).toBeGreaterThan(0);
      expect(table.summary).not.toMatch(/\n/);
    }
    expect(es.placard).not.toBe(en.placard);
    expect(es.summary).not.toBe(en.summary);
  });

  it("is built of brass, steel and wood that cast shadows (R16, R17)", async () => {
    const h = await createHeadlessMachine({ stages: rig(INTERVAL, 0.04), strings: { ...strings, ...fillerStrings(["M09", "M30"]) } });
    const root = h.rt.scene.getObjectByName("M07") as Object3D;
    const materials = new Set<string>();
    root.traverse((o) => {
      if (!(o instanceof Mesh || o instanceof InstancedMesh)) return;
      expect(o.castShadow).toBe(true);
      const material = Array.isArray(o.material) ? o.material[0] : o.material;
      materials.add(material?.name ?? "");
    });
    expect([...materials].sort()).toEqual(["brass", "steel", "wood"]);
  });

  it("passes every marble of 55 sent two seconds apart, at entry speeds from 0.3 to 0.65 m/s, losing and jamming none (M07)", async () => {
    const all = await runs();
    for (const run of all) {
      expect(run.entrySpeeds.every((v) => v >= PORT_SPEED.min && v <= PORT_SPEED.max)).toBe(true);
      expect(run.lost).toEqual([]);
      expect(run.stuck).toBe(0);
      expect(run.passes).toBe(11);
    }
    expect(all.reduce((n, run) => n + run.passes, 0)).toBeGreaterThanOrEqual(50);
  });

  it("makes every marble orbit at least three times before it drops through the centre (M07 pass condition)", async () => {
    for (const run of await runs()) {
      expect(run.orbits).toHaveLength(11);
      for (const orbits of run.orbits) expect(orbits).toBeGreaterThanOrEqual(3);
    }
  });

  it("emits every marble inside the port speed range, takes 6 s on average and 7 s at most, and holds at most 4 marbles (layout)", async () => {
    const all = await runs();
    for (const run of all) {
      for (const v of run.exitSpeeds) {
        expect(v).toBeGreaterThanOrEqual(PORT_SPEED.min);
        expect(v).toBeLessThanOrEqual(PORT_SPEED.max);
      }
      expect(Math.max(...run.transits)).toBeLessThanOrEqual(layout.worstCase);
      expect(run.peak).toBeLessThanOrEqual(layout.capacity);
    }
    const transits = all.flatMap((run) => run.transits);
    expect(transits.reduce((a, b) => a + b, 0) / transits.length).toBeLessThanOrEqual(layout.budget);
  });

  it("sounds a chime at the exit port and a rolling loop that rises while a marble circles (R07)", async () => {
    const { backend } = (await runs())[2] as Run;
    expect(backend.events.some((e) => e.type === "impulse" && e.voice.preset === "chime")).toBe(true);
    expect(backend.events.some((e) => e.type === "loopStart" && e.preset === "roll")).toBe(true);
    const loudest = Math.max(0, ...backend.events.flatMap((e) => (e.type === "loopUpdate" ? [e.params.gain] : [])));
    expect(loudest).toBeGreaterThan(0);
  });
});
