// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Mesh } from "three";
import { fillerCircuit, fillerStage, fillerStrings } from "../../../../tests/fixtures/filler";
import * as strings from "../../../strings/M16";
import { createHeadlessMachine } from "../../harness";
import { addRail } from "../../rail";
import type { StageDefinition } from "../../types";
import { validateStages } from "../../validate";
import { stage } from "./index";
import { layout, path } from "./track";

const modules = { ...fillerStrings(), "../strings/M16.ts": strings };
function arrivalRig(): StageDefinition[] {
  const feed = fillerStage("M30", { entry: { position: { x: -1.8, y: 5.8, z: -0.375 }, heading: Math.PI }, exit: stage.entry });
  const magazine = { min: { x: -3.1, y: 5.65, z: -0.475 }, max: { x: -1.7, y: 5.95, z: -0.275 } };
  const collector = { min: { x: -4.3, y: 5, z: -0.02 }, max: { x: -4, y: 5.3, z: 1.3 } };
  const seated = fillerStage("M13");
  return [
    { ...seated, create(ctx) { const instance = seated.create(ctx); return { build: (world) => instance.build(world), step() {} }; } },
    stage,
    {
      id: "M17", entry: stage.exit, exit: { position: { x: -4.125, y: 5.1, z: 1 }, heading: Math.PI / 2 },
      volumes: [collector], plate: stage.plate, sound: stage.sound,
      create(ctx) { return {
        build(world) {
          addRail(ctx.rapier, world, [{ x: -4.125, y: 5.1, z: 0 }, { x: -4.125, y: 5.1, z: 1.2 }]);
          world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.08, 0.08, 0.02).setTranslation(-4.125, 5.1, 1.22));
        }, step() {},
      }; },
    },
    { ...feed, volumes: [magazine, collector], holdZones: [magazine, collector],
      create(ctx) { const instance = feed.create(ctx); return {
        build: (world) => instance.build(world), reset: () => instance.reset?.(),
        // The test feeder opens its magazine pins every two seconds, matching M16's layout arrival.
        step: (dt) => instance.step(dt * 5 / layout.arrival.spacing),
      }; },
    },
  ];
}

describe("M16 binary counter", () => {
  it("conforms to the stage contract (R01, R07, R14, R16, R17)", async () => {
    expect(() => validateStages(fillerCircuit([stage]))).not.toThrow();
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    for (const lang of [strings.en, strings.es]) {
      expect(lang.placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
      expect(lang.placard.split(/\s+/).length).toBeLessThanOrEqual(80);
      expect(lang.summary.length).toBeGreaterThan(20);
    }
    expect(Object.keys(strings.en)).toEqual(Object.keys(strings.es));
    expect(stage.sound.pass).toEqual({ preset: "tick", pitch: 0.8, gain: 0.4 });
    const h = await createHeadlessMachine({ stages: fillerCircuit([stage]), strings: modules });
    const group = h.rt.scene.getObjectByName("M16")!;
    const kinds = new Set<string>();
    group.traverse((object) => {
      if (object instanceof Mesh) {
        expect(object.castShadow).toBe(true);
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => kinds.add(material.name));
      }
    });
    expect(kinds).toEqual(new Set(["brass", "steel", "wood", "glass"]));
    for (const p of path) expect(layout.volumes.some((v) => p.x >= v.min.x && p.x <= v.max.x && p.y >= v.min.y && p.y <= v.max.y && p.z >= v.min.z && p.z <= v.max.z)).toBe(true);
    h.machine.physics.free();
  });

  it("passes 55 arrivals at the worst-case spacing, counts modulo eight, resets and repeats deterministically in under 30 seconds", async () => {
    const start = performance.now();
    const h = await createHeadlessMachine({ stages: arrivalRig(), strings: modules, search: "?seed=16" });
    const display = h.rt.scene.getObjectByName("M16-count-display")!;
    const digits = ["abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc"];
    const expectDisplay = (count: number) => {
      const visible = display.children.filter((part) => part.name.startsWith("segment-") && part.visible)
        .map((part) => part.name.slice("segment-".length)).sort().join("");
      expect(visible).toBe(digits[count % 8]);
    };
    const histories: unknown[] = [];
    let total = 0;
    for (let run = 0; run < 5; run++) {
      if (run) h.rt.resetAll();
      expect(h.rt.registry.metrics("M16").count).toBe(0);
      expectDisplay(0);
      const entries = new Map<number, number>();
      const lastX = new Map<number, number>();
      const transits: number[] = [];
      let checked = 0;
      for (let step = 0; step < 30 * 120; step++) {
        h.rt.sim.stepN(1);
        for (const marble of h.machine.marbles()) {
          const before = lastX.get(marble.id);
          if (before !== undefined && before > -3 && marble.position.x <= -3 && Math.abs(marble.position.y - 5.8) < 0.04) entries.set(marble.id, h.rt.sim.time);
          lastX.set(marble.id, marble.position.x);
        }
        const metrics = h.rt.registry.metrics("M16");
        const count = Number(metrics.counted);
        if (count !== checked) {
          expect(count).toBe(checked + 1);
          expect(metrics.count).toBe(count % 8);
          expect(metrics.bits).toEqual([count & 1, (count >> 1) & 1, (count >> 2) & 1]);
          expectDisplay(count);
          checked = count;
        }
      }
      const stats = h.machine.stats();
      const passes = h.machine.passes().filter((p) => p.stage === "M16");
      for (const pass of passes) {
        expect(entries.has(pass.marble)).toBe(true);
        transits.push(pass.time - entries.get(pass.marble)!);
      }
      expect(stats.lost).toEqual([]);
      expect(stats.stuckEvents).toEqual([]);
      expect(passes.length).toBe(11);
      expect(checked).toBe(11);
      expect(Math.max(...transits)).toBeLessThanOrEqual(layout.budget);
      expect(passes.every((p) => p.speed >= 0.3 && p.speed <= 0.8)).toBe(true);
      histories.push({ passes, transits, metrics: h.rt.registry.metrics("M16") });
      total += passes.length;
    }
    expect(total).toBeGreaterThanOrEqual(50);
    for (const history of histories) expect(history).toEqual(histories[0]);
    expect(performance.now() - start).toBeLessThan(30_000);
    h.machine.physics.free();
  });
});
