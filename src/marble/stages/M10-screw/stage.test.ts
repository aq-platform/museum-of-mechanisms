// @vitest-environment happy-dom
import { expect, it } from "vitest";
import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { Group, Mesh, Quaternion, Vector3 } from "three";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import { GRAVITY, MARBLE_COUNT, WORLD, PORT_SPEED } from "../../constants";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { addRail } from "../../rail";
import { inBox, Tracker } from "../../tracker";
import { createHeadlessMachine } from "../../harness";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import * as strings from "../../../strings/M10";
import { stage } from "./index";

it("M10 passes 50 queued arrivals within its budget using only screw and discharge-roller contact", async () => {
  const started = performance.now();
  const rapier = await loadRapier();
  const rt = createRuntime({ search: "?seed=10", stringModules: { ...fillerStrings(), "../strings/M10.ts": strings }, uiRoot: document.createElement("div") });
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = 1 / 120;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  const active: { body: RAPIER.RigidBody; id: number; entered: number; peakHeight: number; tracker: Tracker }[] = [];
  const instance = stage.create({ rapier, rt, id: "M10", root: new Group(), rng: rt.rng.stream("M10"), marbles: () => active, passCount: () => 0, laps: () => 0 });
  instance.build(world);
  addRail(rapier, world, [stage.exit.position, { x: 1, y: 6.6, z: 1.875 }]);
  const layout = stageLayout("M10");
  expect(layout.arrival).toEqual({ pattern: "queued", group: 1, spread: 0, spacing: 2 });
  let created = 0;
  const transit: number[] = [];
  try {
    for (let tick = 0; tick < 120 * 110; tick++) {
      const time = tick / 120;
      if (created < 50 && tick % (120 * layout.arrival.spacing) === 0) {
        const body = createMarbleBody(rapier, world, stage.entry.position);
        const speed = [PORT_SPEED.min, PORT_SPEED.max, 0.55][created % 3];
        body.setLinvel({ x: 0, y: 0, z: speed }, true);
        active.push({ body, id: created++, entered: time, peakHeight: stage.entry.position.y,
          tracker: new Tracker([{ id: stage.id, exit: stage.exit, volumes: stage.volumes, holdZones: [] }],
            [stage.entry.position]),
        });
      }
      instance.step(1 / 120);
      world.step();
      for (let i = active.length - 1; i >= 0; i--) {
        const marble = active[i];
        const p = marble.body.translation();
        marble.peakHeight = Math.max(marble.peakHeight, p.y);
        marble.tracker.update(time - marble.entered, [p], [marble.body.linvel()]);
        expect(marble.tracker.lostMarbles(), `marble ${marble.id} lost`).toEqual([]);
        expect(marble.tracker.stuckEvents(), `marble ${marble.id} stuck`).toEqual([]);
        if (marble.tracker.passCount(stage.id) === 1) {
          expect(marble.peakHeight - stage.entry.position.y, `marble ${marble.id} rise`).toBeGreaterThanOrEqual(1.5);
          const speed = marble.body.linvel();
          expect(p.y, `marble ${marble.id} exit height`).toBeCloseTo(6.6, 1);
          expect(Math.abs(p.z - 1.875)).toBeLessThan(0.04);
          const velocity = Math.hypot(speed.x, speed.y, speed.z);
          expect(velocity, `marble ${marble.id} exit speed`).toBeGreaterThanOrEqual(PORT_SPEED.min);
          expect(velocity, `marble ${marble.id} exit speed`).toBeLessThanOrEqual(PORT_SPEED.max);
          expect(marble.tracker.passes()).toHaveLength(1);
          expect(marble.tracker.portViolations()).toEqual([]);
          transit.push(time - marble.entered);
          world.removeRigidBody(marble.body);
          active.splice(i, 1);
        } else {
          expect(stage.volumes.some(v => inBox(p, v)), `marble ${marble.id} lost at ${time}: ${JSON.stringify(p)}`).toBe(true);
          expect(time - marble.entered, `marble ${marble.id} overdue at ${JSON.stringify(p)}`).toBeLessThanOrEqual(layout.budget);
        }
      }
      expect(active.length).toBeLessThanOrEqual(layout.capacity);
      if (transit.length === 50) break;
    }
    expect(transit).toHaveLength(50);
    expect(Math.max(...transit)).toBeLessThanOrEqual(layout.budget);
    expect(performance.now() - started).toBeLessThan(30_000);
  } finally { world.free(); }
});

it("M10 conforms to R01, R07, R14, R16, R17 and the bilingual summary contract", async () => {
  const backend = new NullBackend();
  const rt = createRuntime({ search: "?seed=10", audioBackend: backend,
    stringModules: { "../strings/M10.ts": strings }, uiRoot: document.createElement("div") });
  const rapier = await loadRapier();
  const root = new Group();
  const instance = stage.create({ rapier, rt, id: "M10", root, rng: rt.rng.stream("M10"),
    marbles: () => [], passCount: () => 0, laps: () => 0 });
  for (const lang of ["en", "es"] as const) {
    rt.strings.setLang(lang);
    expect(rt.strings.get("M10", "name")).toBe(strings[lang].name);
    const words = rt.strings.get("M10", "placard").split(/\s+/).length;
    expect(words).toBeGreaterThanOrEqual(40);
    expect(words).toBeLessThanOrEqual(80);
    expect(rt.strings.get("M10", "summary")).toBe(strings[lang].summary);
  }
  let meshes = 0;
  root.traverse(object => {
    if (!(object instanceof Mesh)) return;
    meshes++;
    expect(object.castShadow).toBe(true);
    expect([rt.materials.get("brass"), rt.materials.get("steel"), rt.materials.get("glass")]).toContain(object.material);
  });
  expect(meshes).toBeGreaterThan(10);
  expect(stage.plate.position).toEqual({ x: 3.35, y: 5.8, z: 2.15 });
  rt.audio.setListener(stage.exit.position);
  rt.audio.impulse(stage.exit.position, stage.sound.pass);
  expect(backend.events).toContainEqual({ type: "impulse", voice: { preset: "clank", pitch: 1.65, gain: 0.35, pan: 0 } });
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  try {
    instance.build(world);
    instance.sync?.();
    let rotor: RAPIER.RigidBody | undefined;
    world.forEachRigidBody(body => { if (body.isKinematic() && body.numColliders() === 2) rotor = body; });
    expect(rotor).toBeDefined();
    const initialPosition = { ...rotor!.translation() };
    const initialRotation = { ...rotor!.rotation() };
    const initial = root.children.map(mesh => mesh.quaternion.toArray());
    for (let i = 0; i < 30; i++) { instance.step(1 / 120); world.step(); }
    instance.sync?.();
    expect(root.children.map(mesh => mesh.quaternion.toArray())).not.toEqual(initial);
    expect(rotor!.translation()).toEqual(initialPosition);
    expect(rotor!.rotation()).not.toEqual(initialRotation);
    const physicalRotation = new Quaternion().copy(rotor!.rotation());
    expect(Math.abs(physicalRotation.dot(root.children[0].quaternion))).toBeCloseTo(1, 5);
    expect(new Vector3().copy(rotor!.translation()).distanceTo(root.children[0].position)).toBeCloseTo(0, 5);
    expect(backend.events.some(event => event.type === "impulse" && event.voice.preset === "tick")).toBe(true);
    instance.reset?.();
    instance.sync?.();
    expect(root.children.map(mesh => mesh.quaternion.toArray())).toEqual(initial);
  } finally { world.free(); }
});

it("M10 transfers all circulating marbles between its neighboring fillers for five simulated minutes", async () => {
  const h = await createHeadlessMachine({
    search: "?seed=10",
    stages: fillerCircuit([stage]),
    strings: { ...fillerStrings(), "../strings/M10.ts": strings },
  });
  try {
    h.rt.sim.run(300);
    const stats = h.machine.stats();
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    expect(stats.passCounts.M09).toBeGreaterThanOrEqual(MARBLE_COUNT);
    expect(stats.passCounts.M10).toBeGreaterThanOrEqual(MARBLE_COUNT);
    expect(stats.passCounts.M11).toBeGreaterThanOrEqual(MARBLE_COUNT);
    expect(stats.laps).toBeGreaterThanOrEqual(MARBLE_COUNT);
    expect(h.rt.registry.isOperating("M10")).toBe(true);
  } finally { h.machine.physics.free(); }
});
