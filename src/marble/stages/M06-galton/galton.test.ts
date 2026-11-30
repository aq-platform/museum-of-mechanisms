// @vitest-environment happy-dom
import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { Box3, Group, Mesh, Vector3 } from "three";
import { expect, it } from "vitest";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import * as strings from "../../../strings/M06";
import * as vortexStrings from "../../../strings/M07";
import { GRAVITY, PORT_SPEED, WORLD } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { inBox, Tracker } from "../../tracker";
import { validateStages } from "../../validate";
import { pegs, stage } from "./index";
import { stage as vortex } from "../M07-vortex-funnel";

/** Single-stage headless rig: only tests create incoming marbles, never the stage. */
async function rig() {
  const rapier = await loadRapier();
  const backend = new NullBackend();
  const rt = createRuntime({ search: "?seed=6", stringModules: { "../strings/M06.ts": strings }, audioBackend: backend, uiRoot: document.createElement("div") });
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = 1 / 120;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  const root = new Group();
  const active: { id: number; body: RAPIER.RigidBody; tracker: Tracker; entered: number }[] = [];
  const instance = stage.create({ rapier, rt, root, id: stage.id, rng: rt.rng.stream(stage.id), marbles: () => active, passCount: () => 0, laps: () => 0 });
  instance.build(world);
  return { rapier, world, rt, backend, root, instance, active };
}

it("passes 50 seeded arrivals at M06's worst spacing, within budget and without losing or sticking", async () => {
  const started = performance.now();
  const h = await rig();
  const layout = stageLayout("M06");
  expect(layout.arrival).toEqual({ pattern: "single", group: 1, spread: 0, spacing: 5 });
  const rng = h.rt.rng.stream("M06-test-arrivals");
  let emitted = 0;
  let passed = 0;
  let maximumTransit = 0;
  let maximumOccupancy = 0;
  try {
    for (let step = 0; step < 120 * (49 * layout.arrival.spacing + layout.budget); step++) {
      const time = step / 120;
      if (emitted < 50 && step % (120 * layout.arrival.spacing) === 0) {
        const body = createMarbleBody(h.rapier, h.world, stage.entry.position);
        const speed = emitted === 0 ? PORT_SPEED.min : emitted === 1 ? PORT_SPEED.max : rng.range(PORT_SPEED.min, PORT_SPEED.max);
        body.setLinvel({ x: 0, y: 0, z: -speed }, true);
        h.active.push({ id: emitted++, body, entered: time, tracker: new Tracker([{ ...stage, holdZones: [] }], [stage.entry.position]) });
        maximumOccupancy = Math.max(maximumOccupancy, h.active.length);
      }
      h.instance.step(1 / 120);
      h.world.step();
      for (const marble of [...h.active]) {
        const p = marble.body.translation();
        // Each tracker starts when its marble is injected, rather than at the global test epoch.
        marble.tracker.update(time - marble.entered + 1 / 120, [p], [marble.body.linvel()]);
        const evidence = JSON.stringify({ id: marble.id, time: time - marble.entered, p, v: marble.body.linvel(), metrics: h.instance.metrics?.() });
        expect(marble.tracker.lostCount(), evidence).toBe(0);
        expect(marble.tracker.stuckEvents(), evidence).toEqual([]);
        expect(time - marble.entered, evidence).toBeLessThanOrEqual(layout.budget);
        if (marble.tracker.passCount("M06") === 1) {
          expect(marble.tracker.portViolations(), evidence).toEqual([]);
          expect(Math.abs(p.y - stage.exit.position.y), evidence).toBeLessThan(0.01);
          maximumTransit = Math.max(maximumTransit, time + 1 / 120 - marble.entered);
          h.world.removeRigidBody(marble.body);
          h.active.splice(h.active.indexOf(marble), 1);
          passed++;
        } else {
          expect(stage.volumes.some(v => inBox(p, v)), evidence).toBe(true);
        }
      }
    }
    expect(passed).toBe(50);
    expect(h.active).toHaveLength(0);
    expect(maximumOccupancy).toBeLessThanOrEqual(layout.capacity);
    expect(maximumTransit).toBeLessThanOrEqual(layout.budget);
    const metrics = h.instance.metrics!();
    expect(metrics.rows).toBe(9);
    expect(metrics.bins).toBe(10);
    expect(metrics.arrivals).toBe(50);
    const histogram = metrics.histogram as number[];
    expect(histogram.reduce((a, b) => a + b)).toBe(50);
    expect(histogram.filter(count => count > 0).length).toBeGreaterThan(1);
    expect(h.backend.events.filter(e => e.type === "impulse")).toHaveLength(50);
    h.instance.sync?.();
    h.instance.reset?.();
    expect(h.instance.metrics?.().histogram).toEqual(Array(10).fill(0));
    expect(performance.now() - started).toBeLessThan(30_000);
  } finally { h.world.free(); }
});

it("conforms to the M06 ports, volume, localized placard, synthesized sound, shadows and textured materials (R01, R07, R14, R16, R17)", async () => {
  const h = await rig();
  try {
    validateStages([stage]);
    const layout = stageLayout("M06");
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(pegs.map(row => row.length)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(stage.sound.pass.preset).toBe("chime");
    expect(stage.plate.position).toBeDefined();
    for (const language of ["en", "es"] as const) {
      h.rt.strings.setLang(language);
      expect(h.rt.strings.get("M06", "name")).toBe(strings[language].name);
      expect(strings[language].placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
      expect(strings[language].placard.split(/\s+/).length).toBeLessThanOrEqual(80);
      expect(strings[language].summary.length).toBeGreaterThan(0);
    }
    const kinds = new Set<string>();
    h.root.updateMatrixWorld(true);
    h.root.traverse(object => {
      if (!(object instanceof Mesh)) return;
      expect(object.castShadow).toBe(true);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        kinds.add(material.name);
        expect("map" in material && material.map).toBeTruthy();
      }
      const bounds = new Box3().setFromObject(object);
      for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
        // The common rail extends a rod radius beyond a port face.
        const v = layout.volumes[0]!;
        expect(new Box3(new Vector3(v.min.x, v.min.y, v.min.z - 0.005), new Vector3(v.max.x, v.max.y, v.max.z + 0.005)).containsPoint(new Vector3(x, y, z)), JSON.stringify({ bounds, point: {x,y,z}, geometry: object.geometry.type })).toBe(true);
      }
    });
    expect(kinds.size).toBe(4);
  } finally { h.world.free(); }
});

it.each([
  { name: "fillers", stages: [stage], seed: 6 },
  { name: "the real M07 entrance and fillers", stages: [stage, vortex], seed: 1 },
])("runs M06 with $name for five minutes", async ({ stages, seed }) => {
  const h = await createHeadlessMachine({ stages: fillerCircuit(stages), strings: { ...fillerStrings(), "../strings/M06.ts": strings, "../strings/M07.ts": vortexStrings }, search: `?seed=${seed}` });
  try {
    for (let t = 0; t < 300; t++) {
      h.rt.sim.run(1);
      expect(h.machine.stats().lost, JSON.stringify({ t, marbles: h.machine.marbles(), stats: h.machine.stats(), last: h.machine.passes().slice(-15) })).toEqual([]);
    }
    const stats = h.machine.stats();
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    expect(stats.passCounts.M06).toBeGreaterThanOrEqual(12);
    expect(h.rt.registry.metrics("M06").arrivals).toBe(stats.passCounts.M06);
  } finally { h.machine.physics.free(); }
});
