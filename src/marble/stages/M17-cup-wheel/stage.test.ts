// @vitest-environment happy-dom
import { Group, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import { FIXED_DT } from "../../../core/sim";
import { GRAVITY, PORT_SPEED, WORLD } from "../../constants";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { inBox, Tracker } from "../../tracker";
import { validateStages } from "../../validate";
import type { MarbleHandle, Rapier } from "../../types";
import { stage } from "./index";
import { AXLE, layout, QUARTER } from "./geometry";
import * as strings from "../../../strings/M17";
import { fillerStrings } from "../../../../tests/fixtures/filler";

function physics(r: Rapier) {
  const world = new r.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = FIXED_DT;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  return world;
}

async function harness() {
  const r = await loadRapier();
  const audioBackend = new NullBackend();
  const rt = createRuntime({ audioBackend, search: "?seed=17", stringModules: { ...fillerStrings(), "../strings/M17.ts": strings }, uiRoot: document.createElement("div") });
  const world = physics(r);
  const marbles: MarbleHandle[] = [];
  const root = new Group();
  const instance = stage.create({ rapier: r, rt, root, id: "M17", rng: rt.rng.stream("M17"), marbles: () => marbles, passCount: () => 0, laps: () => 0 });
  instance.build(world);
  return { r, rt, world, marbles, root, instance, audioBackend };
}

describe("M17 Cup wheel", () => {
  it("conforms to the layout, bilingual placard, sound and material contract (R01, R07, R14, R16, R17, R28)", async () => {
    validateStages([stage]);
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(stage.sound.pass).toEqual({ preset: "chime", pitch: 0.73, gain: 0.45 });
    for (const language of [strings.en, strings.es]) {
      expect(language.name.length).toBeGreaterThan(0);
      expect(language.placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
      expect(language.placard.split(/\s+/).length).toBeLessThanOrEqual(80);
      expect(language.summary.length).toBeGreaterThan(0);
      expect(language.summary).not.toMatch(/[\r\n]/);
    }
    const h = await harness();
    try {
      const materials = new Set<string>();
      h.root.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        expect(object.castShadow).toBe(true);
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          materials.add(material.name);
          expect("map" in material && material.map).toBeTruthy();
        }
      });
      expect([...materials].sort()).toEqual(["brass", "glass", "steel", "wood"]);
      expect(h.rt.strings.get("M17", "name")).toBe(strings.en.name);
      h.rt.strings.setLang("es");
      expect(h.rt.strings.get("M17", "placard")).toBe(strings.es.placard);
    } finally { h.world.free(); }
  });

  it("stays still without a load and reproduces the motion after reset on a new world (R22)", async () => {
    const h = await harness();
    for (let i = 0; i < 1200; i++) { h.instance.step(FIXED_DT); h.world.step(); }
    expect(h.instance.metrics?.().angle).toBe(0);
    expect(h.audioBackend.events).toEqual([]);
    const trace = (world: typeof h.world) => {
      const body = createMarbleBody(h.r, world, stage.entry.position);
      body.setLinvel({ x: 0, y: 0, z: 0.55 }, true);
      h.marbles.length = 0;
      h.marbles.push({ id: 0, body });
      const samples = [];
      for (let i = 0; i < 240; i++) {
        h.instance.step(FIXED_DT); world.step();
        if (i % 30 === 0) samples.push({ ...body.translation(), angle: h.instance.metrics?.().angle });
      }
      return samples;
    };
    let next: typeof h.world | undefined;
    try {
      const first = trace(h.world);
      expect(h.instance.metrics?.().angle).toBeGreaterThan(0);
      h.instance.reset!();
      next = physics(h.r);
      h.instance.build(next);
      expect(h.instance.metrics?.().angle).toBe(0);
      expect(h.instance.metrics?.().deliveries).toBe(0);
      expect(trace(next)).toEqual(first);
    } finally { h.world.free(); next?.free(); }
  });

  it("passes 60 marbles at the layout's worst arrival spacing, within budget, with a quarter turn per delivery", async () => {
    const wallStart = performance.now();
    const h = await harness();
    const rng = h.rt.rng.stream("M17-test");
    const active = new Map<number, { started: number; tracker: Tracker }>();
    let spawned = 0, passed = 0;
    let maxTransit = 0;
    const carrying = new Map<number, number>();
    const delivered = new Set<number>();
    const speeds = [PORT_SPEED.min, PORT_SPEED.max, 0.55];
    try {
      expect(layout.arrival).toEqual({ pattern: "single", group: 1, spread: 0, spacing: 2 });
      for (let tick = 0; tick < 120 * (60 * layout.arrival.spacing + 10); tick++) {
        const time = tick * FIXED_DT;
        if (spawned < 60 && tick % (120 * layout.arrival.spacing) === 0) {
          const body = createMarbleBody(h.r, h.world, stage.entry.position);
          const speed = speeds[spawned % 4] ?? rng.range(PORT_SPEED.min, PORT_SPEED.max);
          body.setLinvel({ x: 0, y: 0, z: speed }, true);
          active.set(spawned, { started: time, tracker: new Tracker([{ ...stage, holdZones: [] }], [stage.entry.position]) });
          h.marbles.push({ id: spawned++, body });
        }
        h.instance.step(FIXED_DT);
        h.world.step();
        const metrics = h.instance.metrics!();
        const loadId = metrics.loadedMarble as number;
        if (loadId >= 0 && !carrying.has(loadId)) {
          const p = h.marbles.find((m) => m.id === loadId)!.body.translation();
          carrying.set(loadId, Math.atan2(p.y - AXLE.y, p.z - AXLE.z));
        }
        const releaseId = metrics.releasedMarble as number;
        if (releaseId >= 0 && !delivered.has(releaseId)) {
          const p = h.marbles.find((m) => m.id === releaseId)!.body.translation();
          const turn = carrying.get(releaseId)! - Math.atan2(p.y - AXLE.y, p.z - AXLE.z);
          expect(turn, `marble ${releaseId} carried a quarter turn`).toBeCloseTo(QUARTER, 0);
          delivered.add(releaseId);
        }
        for (let i = h.marbles.length - 1; i >= 0; i--) {
          const { id, body } = h.marbles[i]!;
          const sample = active.get(id)!;
          sample.tracker.update(time + FIXED_DT - sample.started, [body.translation()], [body.linvel()]);
          if (sample.tracker.passCount("M17") === 1) {
            const transit = time + FIXED_DT - sample.started;
            maxTransit = Math.max(maxTransit, transit);
            expect(transit, `marble ${id} transit`).toBeLessThanOrEqual(layout.budget);
            expect(sample.tracker.portViolations(), `marble ${id} exit speed`).toEqual([]);
            expect(Math.abs(body.translation().x - stage.exit.position.x)).toBeLessThan(0.02);
            expect(Math.abs(body.translation().y - stage.exit.position.y)).toBeLessThan(0.005);
            h.world.removeRigidBody(body);
            h.marbles.splice(i, 1); active.delete(id); passed++;
          } else {
            expect(stage.volumes.some((v) => inBox(body.translation(), v)), `marble ${id} remains in volume at ${time}`).toBe(true);
            expect(time - sample.started, `marble ${id} not stalled`).toBeLessThan(layout.worstCase);
          }
          expect(sample.tracker.lostCount()).toBe(0);
          expect(sample.tracker.stuckEvents()).toEqual([]);
        }
        if (spawned === 60 && passed === 60) break;
      }
      expect(passed).toBe(60);
      expect(active.size).toBe(0);
      expect(h.instance.metrics?.().deliveries).toBe(60);
      expect(h.instance.metrics?.().angle).toBeCloseTo(60 * QUARTER, 8);
      expect(delivered.size).toBe(60);
      expect(h.audioBackend.events.filter((e) => e.type === "impulse" && e.voice.preset === "tick")).toHaveLength(60);
      expect(maxTransit).toBeLessThanOrEqual(layout.budget);
      expect(performance.now() - wallStart).toBeLessThan(30_000);
    } finally { h.world.free(); }
  });
});
