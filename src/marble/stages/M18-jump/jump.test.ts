// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { Group, Mesh } from "three";
import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import { FIXED_DT } from "../../../core/sim";
import * as strings from "../../../strings/M18";
import { GRAVITY, MARBLE, WORLD, STUCK_AFTER, STUCK_DISTANCE } from "../../constants";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { inBox } from "../../tracker";
import { stage } from "./index";
import { validateStages } from "../../validate";

it("M18 carries 50 arrivals across the gap within budget, without loss or sticking", async () => {
  const started = performance.now();
  const rapier = await loadRapier();
  const rt = createRuntime({ search: "?seed=42", stringModules: { "../strings/M18.ts": strings }, uiRoot: document.createElement("div") });
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = FIXED_DT;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  const layout = stageLayout("M18");
  const live = new Map<number, { body: RAPIER.RigidBody; entered: number; launched: boolean; crossed: boolean; flightSteps: number; anchor: { x: number; y: number; z: number }; moved: number }>();
  const instance = stage.create({ rapier, rt, id: "M18", root: new Group(), rng: rt.rng.stream("M18"),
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
        const speeds = [0.3, 0.55, 0.8, 0.35, 0.75, 0.4, 0.7, 0.45, 0.65, 0.5, 0.6];
        const speed = speeds[next % speeds.length]!;
        body.setLinvel({ x: 0, y: 0, z: -speed }, true);
        if (next % 2 === 0) body.setAngvel({ x: speed / MARBLE.radius, y: 0, z: 0 }, true);
        live.set(next++, { body, entered: time, launched: false, crossed: false, flightSteps: 0, anchor: { ...layout.entry.position }, moved: time });
      }
      peakOccupancy = Math.max(peakOccupancy, live.size);
      instance.step(FIXED_DT);
      world.step();
      for (const [id, m] of live) {
        const p = m.body.translation();
        if (p.z < -0.45) m.launched = true;
        if (p.z < -0.75) m.crossed = true;
        if (p.z < -0.49 && p.z > -0.72 && p.x > -3.5) {
          let contacts = 0;
          world.contactPairsWith(m.body.collider(0), () => { contacts++; });
          expect(contacts, `marble ${id} unsupported flight`).toBe(0);
          m.flightSteps++;
        }
        if (Math.hypot(p.x - m.anchor.x, p.y - m.anchor.y, p.z - m.anchor.z) >= STUCK_DISTANCE) {
          m.anchor = { x: p.x, y: p.y, z: p.z };
          m.moved = time;
        }
        longestStationary = Math.max(longestStationary, time - m.moved);
        if (p.z > 0 && p.x < -4) {
          expect(Math.abs(p.x + 4.125), `marble ${id} exit alignment`).toBeLessThan(0.04);
          expect(p.y, `marble ${id} exit height`).toBeCloseTo(4, 1);
          expect(m.launched && m.crossed, `marble ${id} crosses 30 cm gap`).toBe(true);
          expect(m.flightSteps).toBeGreaterThan(0);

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

it("M18 conforms to the stage contract (R01, R07, R14, R16, R17) and resets its catcher", async () => {
  validateStages([stage]);
  const backend = new NullBackend();
  const rt = createRuntime({ search: "?seed=42", audioBackend: backend,
    stringModules: { "../strings/M18.ts": strings }, uiRoot: document.createElement("div") });
  const root = new Group();
  const rapier = await loadRapier();
  let world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  let marbles: { id: number; body: RAPIER.RigidBody }[] = [];
  const instance = stage.create({ rapier, rt, id: "M18", root, rng: rt.rng.stream("M18"),
    marbles: () => marbles, passCount: () => 0, laps: () => 0 });
  try {
    for (const lang of ["en", "es"] as const) {
      rt.strings.setLang(lang);
      expect(rt.strings.get("M18", "name")).toBe(strings[lang].name);
      const words = rt.strings.get("M18", "placard").split(/\s+/).length;
      expect(words).toBeGreaterThanOrEqual(40);
      expect(words).toBeLessThanOrEqual(80);
      expect(rt.strings.get("M18", "summary")).toBeTruthy();
    }
    let meshes = 0;
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      meshes++;
      expect(object.castShadow).toBe(true);
      expect([rt.materials.get("brass"), rt.materials.get("steel"), rt.materials.get("glass")]).toContain(object.material);
    });
    expect(meshes).toBeGreaterThan(20);
    expect(stage.entry).toEqual(stageLayout("M18").entry);
    expect(stage.exit).toEqual(stageLayout("M18").exit);
    expect(stage.volumes).toEqual(stageLayout("M18").volumes);
    rt.audio.setListener(stage.exit.position);
    rt.audio.impulse(stage.exit.position, stage.sound.pass);
    expect(backend.events).toContainEqual({ type: "impulse", voice: { preset: "chime", pitch: 1.8, gain: 0.4, pan: 0 } });
    instance.build(world);
    instance.sync?.();
    const initial = root.children.map((m) => m.position.toArray());
    marbles = [{ id: 0, body: createMarbleBody(rapier, world, { x: -3.375, y: 3.95, z: -0.85 }) }];
    for (let tick = 0; tick < 40; tick++) { instance.step(FIXED_DT); world.step(); }
    instance.sync?.();
    expect(root.children.map((m) => m.position.toArray())).not.toEqual(initial);
    instance.reset?.();
    marbles = [];
    world.free();
    world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
    instance.build(world);
    instance.sync?.();
    expect(root.children.map((m) => m.position.toArray())).toEqual(initial);
  } finally {
    world.free();
  }
});
