// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { Group, Mesh } from "three";
import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import { FIXED_DT } from "../../../core/sim";
import * as strings from "../../../strings/M23";
import { GRAVITY, WORLD } from "../../constants";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { inBox } from "../../tracker";
import { stage } from "./index";

it("M23 passes 50 worst-pattern arrivals up the fixed rail with rotating helix contact within budget", async () => {
  const started = performance.now();
  const rapier = await loadRapier();
  const backend = new NullBackend();
  const rt = createRuntime({ search: "?seed=42", audioBackend: backend,
    stringModules: { "../strings/M23.ts": strings }, uiRoot: document.createElement("div") });
  rt.audio.setListener(stage.entry.position);
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = FIXED_DT;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  const layout = stageLayout("M23");
  const live = new Map<number, { body: RAPIER.RigidBody; entered: number; lastY: number; drivenRise: number }>();
  const instance = stage.create({ rapier, rt, id: "M23", root: new Group(), rng: rt.rng.stream("M23"),
    marbles: () => [...live].map(([id, m]) => ({ id, body: m.body })), passCount: () => 0, laps: () => 0 });
  instance.build(world);
  let passed = 0;
  let next = 0;
  let peakOccupancy = 0;
  try {
    for (let tick = 0; tick < (50 * layout.arrival.spacing + layout.budget) / FIXED_DT; tick++) {
      const time = tick * FIXED_DT;
      if (next < 50 && time >= next * layout.arrival.spacing) {
        const body = createMarbleBody(rapier, world, layout.entry.position);
        const speed = [0.3, 0.55, 0.8][next % 3]!;
        body.setLinvel({ x: speed, y: 0, z: 0 }, true);
        live.set(next++, { body, entered: time, lastY: layout.entry.position.y, drivenRise: 0 });
      }
      peakOccupancy = Math.max(peakOccupancy, live.size);
      instance.step(FIXED_DT);
      world.step();
      for (const [id, m] of live) {
        const p = m.body.translation();
        let touchingFlight = false;
        world.contactPairsWith(m.body.collider(0), (other) => {
          if (other.parent()?.isKinematic()) touchingFlight = true;
        });
        if (touchingFlight) m.drivenRise += Math.max(0, p.y - m.lastY);
        m.lastY = p.y;
        if (p.z < layout.exit.position.z) {
          expect(m.drivenRise, `marble ${id} lifted by screw contact`).toBeGreaterThan(1.4);
          expect(time - m.entered).toBeLessThan(layout.budget);
          expect(Math.abs(p.x - layout.exit.position.x), `marble ${id} exit alignment`).toBeLessThan(0.04);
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
    expect(instance.metrics?.().rise).toBeCloseTo(1.5);
    expect(instance.metrics?.().turns).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(30_000);
  } finally { world.free(); }
});

it("M23 conforms to R01, R07, R14, R16, R17 and supplies R10/R28 summaries", async () => {
  const backend = new NullBackend();
  const rt = createRuntime({ search: "?seed=42", audioBackend: backend,
    stringModules: { "../strings/M23.ts": strings }, uiRoot: document.createElement("div") });
  const root = new Group();
  const rapier = await loadRapier();
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  const instance = stage.create({ rapier, rt, id: "M23", root,
    rng: rt.rng.stream("M23"), marbles: () => [], passCount: () => 0, laps: () => 0 });
  try {
    instance.build(world);
    for (const lang of ["en", "es"] as const) {
      rt.strings.setLang(lang);
      expect(rt.strings.get("M23", "name")).toBe(strings[lang].name);
      const words = rt.strings.get("M23", "placard").split(/\s+/).length;
      expect(words).toBeGreaterThanOrEqual(40);
      expect(words).toBeLessThanOrEqual(80);
      expect(rt.strings.get("M23", "summary")).toBe(strings[lang].summary);
      expect(strings[lang].summary).not.toMatch(/\n/);
    }
    const used = new Set();
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      expect(object.castShadow, object.type).toBe(true);
      expect([rt.materials.get("brass"), rt.materials.get("steel"), rt.materials.get("glass"), rt.materials.get("wood")]).toContain(object.material);
      used.add(object.material);
    });
    expect(used.size).toBe(4);
    expect(stage.entry).toEqual(stageLayout("M23").entry);
    expect(stage.exit).toEqual(stageLayout("M23").exit);
    expect(stage.volumes).toEqual(stageLayout("M23").volumes);
    expect(stage.plate.position).toEqual({ x: -0.8, y: 3.8, z: -2.95 });
    const poses = (): number[][] => {
      const out: number[][] = [];
      root.traverse((m) => out.push(m.quaternion.toArray()));
      return out;
    };
    instance.sync?.();
    const initial = poses();
    instance.step(FIXED_DT);
    instance.sync?.();
    expect(poses()).not.toEqual(initial);
    instance.reset?.();
    instance.sync?.();
    expect(poses()).toEqual(initial);
    expect(instance.metrics?.().turns).toBe(0);
    rt.audio.setListener(stage.exit.position);
    rt.audio.impulse(stage.exit.position, stage.sound.pass);
    expect(backend.events).toContainEqual({ type: "impulse", voice: { preset: "clank", pitch: 1.35, gain: 0.22, pan: 0 } });
  } finally { world.free(); }
});
