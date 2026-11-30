// @vitest-environment happy-dom
import type { RigidBody } from "@dimforge/rapier3d-deterministic-compat";
import { Group, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { expect, it } from "vitest";
import { IMPULSE_PRESETS } from "../../../audio/types";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import * as strings from "../../../strings/M05";
import { FIXED_DT } from "../../../core/sim";
import { GRAVITY, PORT_SPEED, WORLD } from "../../constants";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { Tracker, inBox } from "../../tracker";
import { validateStages } from "../../validate";
import { stage } from "./index";
import { LOOP_FIRST, LOOP_LAST, project } from "./track";
import { fillerStage } from "../../../../tests/fixtures/filler";

/** An isolated headless stage rig. Only the test creates/removes marbles, at its source and sink ports. */
async function rig(feed = false) {
  const backend = new NullBackend();
  const rt = createRuntime({ search: "?seed=42", uiRoot: document.createElement("div"),
    stringModules: { "../strings/M05.ts": strings }, audioBackend: backend });
  const rapier = await loadRapier();
  const freshWorld = () => {
    const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
    world.timestep = FIXED_DT;
    world.integrationParameters.lengthUnit = WORLD.lengthUnit;
    world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
    return world;
  };
  let world = freshWorld();
  const root = new Group();
  const balls = new Map<number, RigidBody>();
  let nextId = 0;
  const instance = stage.create({ rapier, rt, id: "M05", root, rng: rt.rng.stream("M05"),
    marbles: () => [...balls].map(([id, body]) => ({ id, body })), passCount: () => 0, laps: () => 0 });
  const feeder = feed ? fillerStage("M04").create({ rapier, rt, id: "M04", root, rng: rt.rng.stream("M04"),
    marbles: () => [...balls].map(([id, body]) => ({ id, body })), passCount: () => 0, laps: () => 0 }) : undefined;
  feeder?.build(world);
  instance.build(world);
  return { rt, get world() { return world; }, root, instance, backend,
    restart() {
      world.free(); world = freshWorld(); balls.clear(); nextId = 0;
      feeder?.reset?.(); feeder?.build(world); instance.reset?.(); instance.build(world);
    },
    source(speed: number) {
      const ball = createMarbleBody(rapier, world, stage.entry.position);
      balls.set(nextId++, ball);
      ball.setLinvel({ x: 0, y: 0, z: speed }, true);
      return ball;
    },
    sink(ball?: RigidBody) {
      for (const [id, body] of balls) {
        if (ball && ball !== body) continue;
        world.removeRigidBody(body);
        balls.delete(id);
      }
    },
    step() { feeder?.step(FIXED_DT); instance.step(FIXED_DT); world.step(); },
  };
}

it("passes 50 seeded worst-pattern arrivals, in continuous loop contact, within budget and 30 wall seconds", async () => {
  const started = performance.now();
  const h = await rig();
  const layout = stageLayout("M05");
  expect(layout.arrival).toEqual({ pattern: "single", group: 1, spread: 0, spacing: 5 });
  const rng = h.rt.rng.stream("M05-test-speeds");
  const transits: number[] = [];
  try {
    for (let arrival = 0; arrival < 50; arrival++) {
      const speed = arrival % 3 === 0 ? PORT_SPEED.min : arrival % 3 === 1 ? PORT_SPEED.max : rng.range(PORT_SPEED.min, PORT_SPEED.max);
      const ball = h.source(speed);
      const tracker = new Tracker([{ id: stage.id, exit: stage.exit, volumes: stage.volumes, holdZones: [] }], [stage.entry.position],
        () => h.rt.audio.impulse(stage.exit.position, stage.sound.pass));
      const visited = new Set<number>();
      let noContact = 0;
      let longestGap = 0;
      let passed = false;
      let removed = false;
      for (let tick = 1; tick <= layout.arrival.spacing / FIXED_DT; tick++) {
        h.step();
        if (removed) continue;
        const p = ball.translation();
        const sensed = project(p);
        if (sensed.segment >= LOOP_FIRST && sensed.segment < LOOP_LAST) {
          visited.add(sensed.segment);
          expect(sensed.offset, `arrival ${arrival} loop offset`).toBeLessThan(0.009);
          let contact = false;
          h.world.contactPairsWith(ball.collider(0), other => {
            if (!other.parent()?.isFixed()) return;
            h.world.contactPair(ball.collider(0), other, manifold => {
              if (manifold.numContacts() > 0) contact = true;
            });
          });
          noContact = contact ? 0 : noContact + 1;
          longestGap = Math.max(longestGap, noContact);
        }
        if (!passed) {
          tracker.update(tick * FIXED_DT, [p], [ball.linvel()]);
          if (tracker.passCount("M05") === 1) {
            passed = true;
            transits.push(tick * FIXED_DT);
            expect(visited.size).toBeGreaterThanOrEqual(30);
            // Allow at most two fixed steps for contact manifolds to hand over between rail facets.
            expect(longestGap, `arrival ${arrival} contact gap`).toBeLessThanOrEqual(2);
            expect(tick * FIXED_DT).toBeLessThanOrEqual(layout.budget);
            expect(tracker.portViolations()).toEqual([]);
          } else {
            expect(stage.volumes.some(v => inBox(p, v)), `arrival ${arrival} stays inside M05`).toBe(true);
          }
        }
        if (passed && p.z < -0.035) { h.sink(); removed = true; }
      }
      expect(passed, `arrival ${arrival} passes`).toBe(true);
      expect(tracker.lostMarbles()).toEqual([]);
      expect(tracker.stuckEvents()).toEqual([]);
      expect(h.instance.metrics?.().motorRunning).toBe(false);
    }
    expect(transits).toHaveLength(50);
    expect(h.backend.events.some(e => e.type === "impulse" && e.voice.preset === "chime")).toBe(true);
    console.info(`M05: ${transits.length} passes, max transit ${Math.max(...transits).toFixed(3)} s, wall ${((performance.now()-started)/1000).toFixed(3)} s`);
    expect(performance.now() - started).toBeLessThan(30_000);
  } finally {
    h.world.free();
    h.rt.materials.dispose();
  }
});

it("passes close followers while earlier pushers are driving or returning", async () => {
  const h = await rig(true);
  const active = new Map<RigidBody, Tracker>();
  let passed = 0;
  try {
    for (let tick = 0; tick < 10 / FIXED_DT; tick++) {
      if (tick === 0 || tick === 180 || tick === 210) {
        const ball = h.source(0.55);
        const upstream = stageLayout("M04");
        active.set(ball, new Tracker([
          { id: "M04", exit: upstream.exit, volumes: upstream.volumes, holdZones: [] },
          { id: stage.id, exit: stage.exit, volumes: stage.volumes, holdZones: [] },
        ], [stage.entry.position]));
      }
      h.step();
      for (const [ball, tracker] of active) {
        const p = ball.translation();
        tracker.update(tick * FIXED_DT, [p], [ball.linvel()]);
        expect(tracker.lostMarbles()).toEqual([]);
        expect(tracker.stuckEvents()).toEqual([]);
        if (tracker.passCount(stage.id) === 1) {
          expect(tracker.portViolations()).toEqual([]);
          passed++;
          active.delete(ball);
          h.sink(ball);
        }
      }
    }
    expect(passed).toBe(3);
    expect(active.size).toBe(0);
  } finally {
    h.world.free();
    h.rt.materials.dispose();
  }
});

it("conforms to M05 ports, bilingual placards and summaries, sound, shadows and textured materials (R01 R07 R14 R16 R17 R28)", async () => {
  validateStages([stage]);
  const layout = stageLayout("M05");
  expect(stage.entry).toEqual(layout.entry);
  expect(stage.exit).toEqual(layout.exit);
  expect(stage.volumes).toEqual(layout.volumes);
  expect(IMPULSE_PRESETS).toContain(stage.sound.pass.preset);
  expect(stage.sound.pass.pitch).toBeGreaterThan(0);
  expect(stage.sound.pass.gain).toBeGreaterThan(0);
  for (const table of [strings.en, strings.es]) {
    expect(table.placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
    expect(table.placard.split(/\s+/).length).toBeLessThanOrEqual(80);
    expect(table.name.length).toBeGreaterThan(0);
    expect(table.summary.length).toBeGreaterThan(0);
  }
  expect(Object.keys(strings.en).sort()).toEqual(Object.keys(strings.es).sort());
  const h = await rig();
  try {
    let meshes = 0;
    h.root.traverse(object => {
      if (!(object instanceof Mesh)) return;
      meshes++;
      expect(object.castShadow).toBe(true);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        expect(material).toBeInstanceOf(MeshStandardMaterial);
        expect((material as MeshStandardMaterial).map).not.toBeNull();
        expect(["steel", "brass"]).toContain(material.name);
      }
    });
    expect(meshes).toBeGreaterThan(0);
    const ball = h.source(0.55);
    for (let i = 0; i < 30; i++) h.step();
    h.instance.sync?.();
    const moving = h.root.getObjectByName("M05 pusher 1")!;
    const before = moving.position.clone();
    for (let i = 0; i < 30; i++) h.step();
    h.instance.sync?.();
    expect(moving.position.distanceTo(before)).toBeGreaterThan(0.01);
    expect(new Vector3().copy(ball.translation()).distanceTo(stage.entry.position)).toBeGreaterThan(0.01);
  } finally {
    h.world.free();
    h.rt.materials.dispose();
  }
});

it("rebuilds its motor and reproduces the same physics after reset (R22)", async () => {
  const h = await rig();
  const trace = () => {
    const ball = h.source(0.55);
    const samples: number[][] = [];
    for (let tick = 0; tick < 450; tick++) {
      h.step();
      if (tick % 12 === 0) {
        const p = ball.translation();
        samples.push([p.x, p.y, p.z]);
      }
    }
    return samples;
  };
  try {
    const first = trace();
    h.restart();
    expect(h.instance.metrics?.().motorRunning).toBe(false);
    expect(trace()).toEqual(first);
  } finally {
    h.world.free();
    h.rt.materials.dispose();
  }
});
