// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { Group, Mesh } from "three";
import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import { FIXED_DT } from "../../../core/sim";
import * as strings from "../../../strings/M01";
import { GRAVITY, WORLD, STUCK_AFTER, STUCK_DISTANCE } from "../../constants";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { inBox } from "../../tracker";
import { stage } from "./index";

it("M01 carries 50 floor arrivals in buckets to the top within budget, without loss or sticking", async () => {
  const started = performance.now();
  const rapier = await loadRapier();
  const rt = createRuntime({ search: "?seed=42", stringModules: { "../strings/M01.ts": strings }, uiRoot: document.createElement("div") });
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = FIXED_DT;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  const layout = stageLayout("M01");
  const live = new Map<number, { body: RAPIER.RigidBody; entered: number; peak: number; anchor: { x: number; y: number; z: number }; moved: number }>();
  const instance = stage.create({ rapier, rt, id: "M01", root: new Group(), rng: rt.rng.stream("M01"),
    marbles: () => [...live].map(([id, m]) => ({ id, body: m.body })), passCount: () => 0, laps: () => 0 });
  instance.build(world);
  let passed = 0;
  let next = 0;
  let peakOccupancy = 0;
  let longestStationary = 0;
  const transits: number[] = [];
  try {
    for (let tick = 0; tick < (50 * layout.arrival.spacing + layout.budget) / FIXED_DT; tick++) {
      const time = tick * FIXED_DT;
      if (next < 50 && time >= next * layout.arrival.spacing) {
        const body = createMarbleBody(rapier, world, layout.entry.position);
        // The source supplies the allowed incoming speed only when creating a new test marble.
        const speed = [0.3, 0.55, 0.8][next % 3]!;
        body.setLinvel({ x: 0, y: 0, z: -speed }, true);
        live.set(next++, { body, entered: time, peak: 0.3, anchor: { ...layout.entry.position }, moved: time });
      }
      peakOccupancy = Math.max(peakOccupancy, live.size);
      instance.step(FIXED_DT);
      world.step();
      for (const [id, m] of live) {
        const p = m.body.translation();
        m.peak = Math.max(m.peak, p.y);
        if (Math.hypot(p.x - m.anchor.x, p.y - m.anchor.y, p.z - m.anchor.z) >= STUCK_DISTANCE) {
          m.anchor = { x: p.x, y: p.y, z: p.z };
          m.moved = time;
        }
        longestStationary = Math.max(longestStationary, time - m.moved);
        if (p.x < layout.exit.position.x) {
          expect(Math.abs(p.z), `marble ${id} exit alignment`).toBeLessThan(0.04);
          expect(p.y, `marble ${id} top arrival`).toBeCloseTo(11.5, 1);
          expect(m.peak).toBeGreaterThan(11.49);
          const v = m.body.linvel();
          expect(Math.hypot(v.x, v.y, v.z)).toBeGreaterThanOrEqual(0.3);
          expect(Math.hypot(v.x, v.y, v.z)).toBeLessThanOrEqual(0.8);
          transits.push(time - m.entered);
          world.removeRigidBody(m.body);
          live.delete(id);
          passed++;
        } else {
          // Check every physics step without constructing assertion messages on the hot path.
          if (!layout.volumes.some((box) => inBox(p, box))) {
            expect.fail(`marble ${id} outside volume at ${time}: ${JSON.stringify(p)}`);
          }
          if (time - m.entered >= layout.budget) {
            expect.fail(`marble ${id} over transit budget at ${JSON.stringify(p)}`);
          }
        }
      }
    }
    expect(passed).toBe(50);
    expect(live.size).toBe(0);
    expect(peakOccupancy).toBeLessThanOrEqual(layout.capacity);
    expect(longestStationary).toBeLessThan(STUCK_AFTER);
    expect(Math.max(...transits)).toBeLessThanOrEqual(layout.budget);
    expect(performance.now() - started).toBeLessThan(30_000);
  } finally {
    world.free();
  }
});

it("M01 conforms to R01, R07, R14, R16 and R17", async () => {
  const backend = new NullBackend();
  const rt = createRuntime({ search: "?seed=42", audioBackend: backend,
    stringModules: { "../strings/M01.ts": strings }, uiRoot: document.createElement("div") });
  const root = new Group();
  const instance = stage.create({ rapier: await loadRapier(), rt, id: "M01", root,
    rng: rt.rng.stream("M01"), marbles: () => [], passCount: () => 0, laps: () => 0 });
  for (const lang of ["en", "es"] as const) {
    rt.strings.setLang(lang);
    expect(rt.strings.get("M01", "name")).toBe(strings[lang].name);
    const words = rt.strings.get("M01", "placard").split(/\s+/).length;
    expect(words).toBeGreaterThanOrEqual(40);
    expect(words).toBeLessThanOrEqual(80);
    expect(rt.strings.get("M01", "summary")).toBeTruthy();
  }
  let meshes = 0;
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    meshes++;
    expect(object.castShadow).toBe(true);
    expect([rt.materials.get("brass"), rt.materials.get("steel"), rt.materials.get("glass")]).toContain(object.material);
  });
  expect(meshes).toBeGreaterThan(20);
  expect(stage.plate.position.x).toBeGreaterThan(4);
  rt.audio.setListener(stage.exit.position);
  rt.audio.impulse(stage.exit.position, stage.sound.pass);
  expect(backend.events).toContainEqual({ type: "impulse", voice: { preset: "clank", pitch: 0.72, gain: 0.45, pan: 0 } });
  // Reset and sync restore every bucket and the chain to their initial poses.
  instance.sync?.();
  const initial = root.children.map((m) => m.position.toArray());
  instance.step(FIXED_DT);
  instance.sync?.();
  expect(root.children.map((m) => m.position.toArray())).not.toEqual(initial);
  instance.reset?.();
  instance.sync?.();
  expect(root.children.map((m) => m.position.toArray())).toEqual(initial);
});
