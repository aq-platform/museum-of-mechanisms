// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { Group, Mesh } from "three";
import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { NullBackend } from "../../../audio/null-backend";
import { AudioEngine } from "../../../audio/engine";
import { createRuntime } from "../../../core/runtime";
import { FIXED_DT } from "../../../core/sim";
import * as strings from "../../../strings/M12";
import { GRAVITY, WORLD } from "../../constants";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { inBox } from "../../tracker";
import { stage } from "./index";

await loadRapier();

it("M12 passes 54 worst-pattern arrivals through three drum heads and a cup within budget", async () => {
  const started = performance.now();
  const rapier = await loadRapier();
  let audioTime = 0;
  const backend = new NullBackend();
  const rt = { ...createRuntime({ search: "?seed=42", stringModules: { "../strings/M12.ts": strings }, uiRoot: document.createElement("div") }),
    audio: new AudioEngine(backend, { now: () => audioTime }) };
  rt.audio.setListener(stage.entry.position);
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = FIXED_DT;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  const layout = stageLayout("M12");
  const live = new Map<number, { body: RAPIER.RigidBody; entered: number; vy: number; bounces: number[] }>();
  const instance = stage.create({ rapier, rt, id: "M12", root: new Group(), rng: rt.rng.stream("M12"),
    marbles: () => [...live].map(([id, m]) => ({ id, body: m.body })), passCount: () => 0, laps: () => 0 });
  instance.build(world);
  let passed = 0;
  let next = 0;
  let peakOccupancy = 0;
  try {
    for (let tick = 0; tick < (18 * layout.arrival.spacing + layout.budget) / FIXED_DT; tick++) {
      const time = tick * FIXED_DT;
      audioTime = time;
      if (next < 54 && time >= Math.floor(next / layout.arrival.group) * layout.arrival.spacing + (next % layout.arrival.group) * layout.arrival.spread / (layout.arrival.group - 1)) {
        const body = createMarbleBody(rapier, world, layout.entry.position);
        const speed = [0.3, 0.55, 0.8][next % 3]!;
        body.setLinvel({ x: -speed, y: 0, z: 0 }, true);
        live.set(next++, { body, entered: time, vy: 0, bounces: [] });
      }
      peakOccupancy = Math.max(peakOccupancy, live.size);
      instance.step(FIXED_DT);
      world.step();
      for (const [id, m] of live) {
        const p = m.body.translation();
        const v = m.body.linvel();
        if (m.vy < -0.05 && v.y > 0.05) {
          for (let drum = 0; drum < 3; drum++) {
            if (Math.abs(p.y - (5.95 - 0.15 * drum)) < 0.025 && !m.bounces.includes(drum)) {
              m.bounces.push(drum);
            }
          }
        }
        m.vy = v.y;
        if (p.x < layout.exit.position.x) {
          expect(Math.abs(p.z - layout.exit.position.z), `marble ${id} exit alignment`).toBeLessThan(0.04);
          expect(Math.abs(p.y - layout.exit.position.y)).toBeLessThan(0.05);
          expect(Math.hypot(v.x, v.y, v.z)).toBeGreaterThanOrEqual(0.3);
          expect(Math.hypot(v.x, v.y, v.z)).toBeLessThanOrEqual(0.8);
          expect(m.bounces, `marble ${id} bounces in drum order`).toEqual([0, 1, 2]);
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
    expect(passed).toBe(54);
    expect(live.size).toBe(0);
    expect(peakOccupancy).toBeLessThanOrEqual(layout.capacity);
    const tones = backend.events.filter((e) => e.type === "impulse");
    expect(tones).toHaveLength(162);
    expect(instance.metrics?.()).toEqual({ drum1: 54, drum2: 54, drum3: 54, caught: 54 });
    instance.reset?.();
    expect(instance.metrics?.()).toEqual({ drum1: 0, drum2: 0, drum3: 0, caught: 0 });
    expect(performance.now() - started).toBeLessThan(30_000);
  } finally { world.free(); }
});

it("M12 conforms to R01, R07, R14, R16, R17 and supplies R10/R28 summaries", async () => {
  const backend = new NullBackend();
  const rt = createRuntime({ search: "?seed=42", audioBackend: backend,
    stringModules: { "../strings/M12.ts": strings }, uiRoot: document.createElement("div") });
  const root = new Group();
  const rapier = await loadRapier();
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  const instance = stage.create({ rapier, rt, id: "M12", root,
    rng: rt.rng.stream("M12"), marbles: () => [], passCount: () => 0, laps: () => 0 });
  try {
    instance.build(world);
    for (const lang of ["en", "es"] as const) {
      rt.strings.setLang(lang);
      expect(rt.strings.get("M12", "name")).toBe(strings[lang].name);
      const words = rt.strings.get("M12", "placard").split(/\s+/).length;
      expect(words).toBeGreaterThanOrEqual(40);
      expect(words).toBeLessThanOrEqual(80);
      expect(rt.strings.get("M12", "summary")).toBe(strings[lang].summary);
    }
    const used = new Set();
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      expect(object.castShadow, object.type).toBe(true);
      expect([rt.materials.get("brass"), rt.materials.get("steel"), rt.materials.get("glass"), rt.materials.get("wood")]).toContain(object.material);
      used.add(object.material);
    });
    expect(used.size).toBe(4);
    expect(stage.entry).toEqual(stageLayout("M12").entry);
    expect(stage.exit).toEqual(stageLayout("M12").exit);
    expect(stage.volumes).toEqual(stageLayout("M12").volumes);
    expect(stage.plate.position).toEqual({ x: -0.7, y: 6.3, z: 2.9 });
    instance.reset?.();
    expect(Object.values(instance.metrics?.() ?? {})).toEqual([0, 0, 0, 0]);
    rt.audio.setListener(stage.exit.position);
    rt.audio.impulse(stage.exit.position, stage.sound.pass);
    expect(backend.events).toContainEqual({ type: "impulse", voice: { preset: "chime", pitch: 0.75, gain: 0.2, pan: 0 } });
  } finally { world.free(); }
});
