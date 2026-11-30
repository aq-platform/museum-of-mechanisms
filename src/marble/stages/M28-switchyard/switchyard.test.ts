// @vitest-environment happy-dom
import { Group, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { createRuntime } from "../../../core/runtime";
import { NullBackend } from "../../../audio/null-backend";
import { createMarbleBody } from "../../marble-body";
import { createHeadlessMachine } from "../../harness";
import { GRAVITY, WORLD } from "../../constants";
import { loadRapier } from "../../rapier";
import { Tracker, inBox } from "../../tracker";
import type { MarbleHandle } from "../../types";
import { validateStages } from "../../validate";
import * as strings from "../../../strings/M28";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import { stage } from "./index";
import { layout, tracks } from "./track";

async function run(spread: number, count = 52) {
  const rapier = await loadRapier();
  const audioBackend = new NullBackend();
  const rt = createRuntime({ search: "?seed=28", uiRoot: document.createElement("div"),
    stringModules: { ...fillerStrings(), "../strings/M28.ts": strings }, audioBackend });
  const root = new Group();
  const active: (MarbleHandle & { start: number; tracker: Tracker; branch: number | null })[] = [];
  const instance = stage.create({ rapier, rt, root, id: stage.id, rng: rt.rng.stream(stage.id),
    marbles: () => active, passCount: () => 0, laps: () => 0 });
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = 1 / 120;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  instance.build(world);
  const results: { id: number; branch: number | null; duration: number; speed: number }[] = [];
  let emitted = 0;
  const speeds = [0.3, 0.8, 0.55];
  try {
    for (let step = 0; step < (Math.ceil(count / 2) * layout.arrival.spacing + 5) * 120; step++) {
      const time = step / 120;
      const arrival = Math.floor(emitted / layout.arrival.group) * layout.arrival.spacing + (emitted % 2) * spread;
      if (emitted < count && time >= arrival) {
        const p = stage.entry.position;
        const body = createMarbleBody(rapier, world, p);
        body.setLinvel({ x: 0, y: 0, z: speeds[emitted % speeds.length]! }, true);
        const tracker = new Tracker([{ id: stage.id, exit: stage.exit, volumes: stage.volumes, holdZones: [] }], [p]);
        active.push({ id: emitted++, body, start: time, tracker, branch: null });
      }
      instance.step(1 / 120);
      world.step();
      instance.sync?.();
      for (let j = active.length - 1; j >= 0; j--) {
        const m = active[j]!;
        const p = m.body.translation();
        const v = m.body.linvel();
        m.tracker.update(time - m.start, [p], [v]);
        if (p.z > 0.65 && p.z < 0.75) {
          const nearest = tracks.map((path) => Math.min(...path.map((q) => q.distanceTo(p))));
          m.branch = nearest.indexOf(Math.min(...nearest));
        }
        expect(m.tracker.lostCount(), `lost marble ${m.id}`).toBe(0);
        expect(m.tracker.stuckEvents()).toEqual([]);
        if (m.tracker.passCount(stage.id) > 0) {
          const pass = m.tracker.passes()[0]!;
          results.push({ id: m.id, branch: m.branch, duration: time - m.start, speed: pass.speed });
          world.removeRigidBody(m.body);
          active.splice(j, 1);
        } else {
          expect(stage.volumes.some((b) => inBox(p, b)), `marble ${m.id}: ${JSON.stringify(p)}`).toBe(true);
          expect(time - m.start, `marble ${m.id}: ${JSON.stringify(p)}`).toBeLessThan(layout.budget);
        }
      }
    }
    return { results: results.sort((a, b) => a.id - b.id), metrics: instance.metrics!(), audio: audioBackend.events };
  } finally {
    world.free();
    rt.materials.dispose();
  }
}

describe("M28 Switchyard (M28, R01, R07, R10, R14, R16, R17, R28, R30)", () => {
  it("hands marbles between the switchyard and adjacent fillers", async () => {
    const h = await createHeadlessMachine({
      stages: fillerCircuit([stage]),
      strings: { ...fillerStrings(), "../strings/M28.ts": strings },
      search: "?seed=28",
    });
    h.rt.sim.run(72);
    const stats = h.machine.stats();
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    for (const id of ["M27", "M28", "M29"]) {
      expect(stats.passCounts[id], `${id} passes`).toBeGreaterThan(0);
      expect(h.rt.registry.isOperating(id), `${id} operating`).toBe(true);
    }
  });

  it("carries at least 50 marbles through the physical switch in rotation within the paired-arrival budget", async () => {
    const start = performance.now();
    const result = await run(layout.arrival.spread);
    expect(result.results).toHaveLength(52);
    expect(result.results.map((r) => r.branch)).toEqual(Array.from({ length: 52 }, (_, i) => i % 3));
    for (const r of result.results) {
      expect(r.duration).toBeLessThanOrEqual(layout.budget);
      expect(r.speed).toBeGreaterThanOrEqual(0.3);
      expect(r.speed).toBeLessThanOrEqual(0.8);
    }
    expect(result.metrics).toMatchObject({ left: 18, centre: 17, right: 17, completed: 52 });
    expect(result.audio.some((e) => e.type === "impulse" && e.voice.preset === "tick")).toBe(true);
    expect(performance.now() - start).toBeLessThan(30_000);
  });

  it("conforms to the stage ports, bilingual placards, sound, shadows and materials", async () => {
    validateStages([stage]);
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    for (const language of [strings.en, strings.es]) {
      const count = language.placard.split(/\s+/).length;
      expect(count).toBeGreaterThanOrEqual(40);
      expect(count).toBeLessThanOrEqual(80);
      expect(language.summary.length).toBeGreaterThan(0);
    }
    const rt = createRuntime({ search: "?seed=28", stringModules: fillerStrings(), uiRoot: document.createElement("div") });
    const root = new Group();
    stage.create({ rapier: await loadRapier(), rt, root, id: stage.id, rng: rt.rng.stream(stage.id),
      marbles: () => [], passCount: () => 0, laps: () => 0 });
    let meshes = 0;
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      meshes++;
      expect(object.castShadow).toBe(true);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        expect([rt.materials.get("steel"), rt.materials.get("brass"), rt.materials.get("glass")]).toContain(material);
        expect("map" in material && material.map).toBeTruthy();
      }
    });
    expect(meshes).toBeGreaterThan(3);
    expect(stage.sound.pass).toEqual({ preset: "clank", pitch: 1.65, gain: 0.35 });
    rt.materials.dispose();
  });
});
