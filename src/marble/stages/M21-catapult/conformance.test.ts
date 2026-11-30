// @vitest-environment happy-dom
import { Group, Mesh } from "three";
import { expect, it } from "vitest";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import * as strings from "../../../strings/M21";
import { GRAVITY, PORT_SPEED, WORLD } from "../../constants";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { inBox, Tracker } from "../../tracker";
import type { MarbleHandle } from "../../types";
import { validateStages } from "../../validate";
import { CUP_REST, NET, floorTop } from "./geometry";
import { stage } from "./index";

it("M21 conforms to bilingual placards, sound, shadows and textured materials (R01, R07, R14, R16, R17, R28)", async () => {
  validateStages([stage]);
  for (const language of [strings.en, strings.es]) {
    expect(language.name.length).toBeGreaterThan(0);
    expect(language.summary.length).toBeGreaterThan(0);
    expect(language.placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
    expect(language.placard.split(/\s+/).length).toBeLessThanOrEqual(80);
  }
  const rt = createRuntime({ search: "?seed=21", stringModules: { "../strings/M21.ts": strings }, uiRoot: document.createElement("div") });
  const root = new Group();
  try {
    stage.create({ rapier: await loadRapier(), rt, root, id: stage.id, rng: rt.rng.stream(stage.id),
      marbles: () => [], passCount: () => 0, laps: () => 0 });
    let meshes = 0;
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      meshes++;
      expect(object.castShadow, object.geometry.type).toBe(true);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        expect([rt.materials.get("brass"), rt.materials.get("steel"), rt.materials.get("wood")]).toContain(material);
        expect("map" in material && material.map).toBeTruthy();
      }
    });
    expect(meshes).toBeGreaterThan(10);
    expect(stage.sound.pass).toEqual({ preset: "clank", pitch: 1.5, gain: 0.7 });
  } finally {
    rt.materials.dispose();
  }
});

it.each([
  { speed: PORT_SPEED.min, lateral: 0, vertical: 0 },
  { speed: 0.55, lateral: 0, vertical: 0 },
  { speed: PORT_SPEED.max, lateral: 0, vertical: 0 },
  // M20's physical handoff includes residual sideways roll and a small bounce.
  { speed: 0.7, lateral: 0.17, vertical: 0.1 },
  { speed: 0.7, lateral: -0.17, vertical: 0.1 },
])("throws 52 distinct marbles with entry $speed m/s, lateral $lateral and vertical $vertical through the upper net within 30 s", async ({ speed, lateral, vertical }) => {
  const started = performance.now();
  const layout = stageLayout("M21");
  expect(layout.arrival).toEqual({ pattern: "single", group: 1, spread: 0, spacing: 2 });
  const rapier = await loadRapier();
  const audio = new NullBackend();
  const rt = createRuntime({ search: "?seed=21", stringModules: { "../strings/M21.ts": strings },
    uiRoot: document.createElement("div"), audioBackend: audio });
  const active: (MarbleHandle & { start: number; tracker: Tracker; cup: boolean; flight: boolean; net: boolean })[] = [];
  // The engine drops sounds past its voice limit, which depends on wall-clock speed, so count the stage's own requests.
  const clanks: number[] = [];
  const play = rt.audio.impulse.bind(rt.audio);
  rt.audio.impulse = (position, options) => {
    if (options.preset === "clank") clanks.push(1);
    play(position, options);
  };
  const instance = stage.create({ rapier, rt, root: new Group(), id: stage.id, rng: rt.rng.stream(stage.id),
    marbles: () => active, passCount: () => 0, laps: () => 0 });
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = 1 / 120;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  let emitted = 0;
  const completed: number[] = [];
  try {
    instance.build(world);
    for (let tick = 0; tick < (51 * layout.arrival.spacing + layout.worstCase + 1) * 120; tick++) {
      const time = tick / 120;
      if (emitted < 52 && time >= emitted * layout.arrival.spacing) {
        const body = createMarbleBody(rapier, world, stage.entry.position);
        const heading = stage.entry.heading;
        body.setLinvel({ x: speed * Math.cos(heading) + lateral, y: vertical, z: speed * Math.sin(heading) }, true);
        body.setAngvel({ x: speed / 0.0102 * Math.sin(heading), y: 0, z: -(speed * Math.cos(heading) + lateral) / 0.0102 }, true);
        active.push({ id: emitted++, body, start: time, cup: false, flight: false, net: false,
          tracker: new Tracker([{ ...stage, holdZones: [] }], [stage.entry.position]) });
      }
      instance.step(1 / 120);
      world.step();
      for (let i = active.length - 1; i >= 0; i--) {
        const m = active[i]!;
        const p = m.body.translation();
        const v = m.body.linvel();
        m.tracker.update(time - m.start, [p], [v]);
        m.cup ||= CUP_REST.distanceTo(p) < 0.06 && Math.hypot(v.x, v.y, v.z) < 0.5;
        m.flight ||= m.cup && p.y > stage.exit.position.y + 0.1 && v.y > 0;
        m.net ||= m.flight && p.x > NET.west && p.x < NET.east && p.z > NET.gateZ && p.z < NET.south
          && p.y < floorTop(p.z) + 0.06 && v.y <= 0;
        expect(m.tracker.lostCount()).toBe(0);
        expect(m.tracker.stuckEvents()).toEqual([]);
        expect(time - m.start).toBeLessThanOrEqual(layout.budget);
        if (m.tracker.passCount(stage.id) > 0) {
          expect({ cup: m.cup, flight: m.flight, net: m.net }, `marble ${m.id}`).toEqual({ cup: true, flight: true, net: true });
          const speed = m.tracker.passes()[0]!.speed;
          expect(speed).toBeGreaterThanOrEqual(PORT_SPEED.min);
          expect(speed).toBeLessThanOrEqual(PORT_SPEED.max);
          completed.push(m.id);
          world.removeRigidBody(m.body);
          active.splice(i, 1);
        } else {
          expect(stage.volumes.some((box) => inBox(p, box)), `marble ${m.id}`).toBe(true);
        }
      }
    }
    expect(completed).toEqual(Array.from({ length: 52 }, (_, i) => i));
    expect(active).toHaveLength(0);
    expect(instance.metrics!()["throws"]).toBe(52);
    expect(clanks).toHaveLength(52);
    expect(performance.now() - started).toBeLessThan(30_000);
  } finally {
    world.free();
    rt.materials.dispose();
  }
});
