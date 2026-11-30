// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { Group, Mesh } from "three";
import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { NullBackend } from "../../../audio/null-backend";
import { AudioEngine } from "../../../audio/engine";
import { createRuntime } from "../../../core/runtime";
import { FIXED_DT } from "../../../core/sim";
import * as strings from "../../../strings/M22";
import { GRAVITY, WORLD } from "../../constants";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { inBox } from "../../tracker";
import { stage } from "./index";

it("M22 passes 50 worst-pattern arrivals through all six bells within budget", async () => {
  const started = performance.now();
  const rapier = await loadRapier();
  let audioTime = 0;
  const backend = new NullBackend();
  const rt = { ...createRuntime({ search: "?seed=42", stringModules: { "../strings/M22.ts": strings }, uiRoot: document.createElement("div") }),
    audio: new AudioEngine(backend, { now: () => audioTime }) };
  rt.audio.setListener(stage.entry.position);
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = FIXED_DT;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  const layout = stageLayout("M22");
  const live = new Map<number, { body: RAPIER.RigidBody; entered: number }>();
  const instance = stage.create({ rapier, rt, id: "M22", root: new Group(), rng: rt.rng.stream("M22"),
    marbles: () => [...live].map(([id, m]) => ({ id, body: m.body })), passCount: () => 0, laps: () => 0 });
  instance.build(world);
  let passed = 0;
  let next = 0;
  let peakOccupancy = 0;
  try {
    for (let tick = 0; tick < (50 * layout.arrival.spacing + layout.budget) / FIXED_DT; tick++) {
      const time = tick * FIXED_DT;
      audioTime = time;
      if (next < 50 && time >= next * layout.arrival.spacing) {
        const body = createMarbleBody(rapier, world, layout.entry.position);
        const speed = [0.3, 0.55, 0.8][next % 3]!;
        body.setLinvel({ x: 0, y: 0, z: -speed }, true);
        live.set(next++, { body, entered: time });
      }
      peakOccupancy = Math.max(peakOccupancy, live.size);
      instance.step(FIXED_DT);
      world.step();
      for (const [id, m] of live) {
        const p = m.body.translation();
        if (p.x > layout.exit.position.x) {
          expect(Math.abs(p.z - layout.exit.position.z), `marble ${id} exit alignment`).toBeLessThan(0.04);
          expect(Math.abs(p.y - layout.exit.position.y)).toBeLessThan(0.05);
          const v = m.body.linvel();
          expect(Math.hypot(v.x, v.y, v.z)).toBeGreaterThanOrEqual(0.3);
          expect(Math.hypot(v.x, v.y, v.z)).toBeLessThanOrEqual(0.8);
          world.removeRigidBody(m.body);
          live.delete(id);
          passed++;
        } else if (!layout.volumes.some((box) => inBox(p, box))) {
          expect.fail(`marble ${id} outside volume at ${time}: ${JSON.stringify(p)}; metrics ${JSON.stringify(instance.metrics?.())}`);
        } else if (time - m.entered >= layout.budget) {
          expect.fail(`marble ${id} over budget: ${JSON.stringify(p)}; metrics ${JSON.stringify(instance.metrics?.())}`);
        }
      }
    }
    expect(passed).toBe(50);
    expect(live.size).toBe(0);
    expect(peakOccupancy).toBeLessThanOrEqual(layout.capacity);
    const tones = backend.events.filter((e) => e.type === "impulse");
    expect(tones).toHaveLength(300);
    for (const pitch of [1, 9 / 8, 5 / 4, 4 / 3, 3 / 2, 5 / 3]) {
      expect(tones.filter((e) => e.voice.preset === "bell" && e.voice.pitch === pitch)).toHaveLength(50);
    }
    expect(instance.metrics?.()).toEqual(Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`bell${i + 1}`, 50])));
    expect(performance.now() - started).toBeLessThan(30_000);
  } finally { world.free(); }
});

it("M22 conforms to R01, R07, R14, R16, R17 and supplies R10/R28 summaries", async () => {
  const backend = new NullBackend();
  const rt = createRuntime({ search: "?seed=42", audioBackend: backend,
    stringModules: { "../strings/M22.ts": strings }, uiRoot: document.createElement("div") });
  const root = new Group();
  const rapier = await loadRapier();
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  const instance = stage.create({ rapier, rt, id: "M22", root,
    rng: rt.rng.stream("M22"), marbles: () => [], passCount: () => 0, laps: () => 0 });
  try {
    instance.build(world);
    for (const lang of ["en", "es"] as const) {
      rt.strings.setLang(lang);
      expect(rt.strings.get("M22", "name")).toBe(strings[lang].name);
      const words = rt.strings.get("M22", "placard").split(/\s+/).length;
      expect(words).toBeGreaterThanOrEqual(40);
      expect(words).toBeLessThanOrEqual(80);
      expect(rt.strings.get("M22", "summary")).toBe(strings[lang].summary);
    }
    const used = new Set();
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      expect(object.castShadow, object.type).toBe(true);
      expect([rt.materials.get("brass"), rt.materials.get("steel"), rt.materials.get("glass"), rt.materials.get("wood")]).toContain(object.material);
      used.add(object.material);
    });
    expect(used.size).toBe(4);
    expect(stage.entry).toEqual(stageLayout("M22").entry);
    expect(stage.exit).toEqual(stageLayout("M22").exit);
    expect(stage.volumes).toEqual(stageLayout("M22").volumes);
    expect(stage.plate.position).toEqual({ x: -2.45, y: 3.7, z: -2.9 });
    const poses = (): number[][] => root.children.map((m) => m.quaternion.toArray());
    instance.sync?.();
    const initial = poses();
    instance.step(FIXED_DT);
    instance.sync?.();
    expect(poses()).not.toEqual(initial);
    instance.reset?.();
    instance.sync?.();
    expect(poses()).toEqual(initial);
    expect(Object.values(instance.metrics?.() ?? {})).toEqual([0, 0, 0, 0, 0, 0]);
    rt.audio.setListener(stage.exit.position);
    rt.audio.impulse(stage.exit.position, stage.sound.pass);
    expect(backend.events).toContainEqual({ type: "impulse", voice: { preset: "chime", pitch: 5 / 3, gain: 0.15, pan: 0 } });
  } finally { world.free(); }
});
