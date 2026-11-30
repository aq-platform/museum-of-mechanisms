// @vitest-environment happy-dom
import { Group, Mesh, MeshStandardMaterial } from "three";
import { describe, expect, it, vi } from "vitest";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import { FIXED_DT } from "../../../core/sim";
import * as strings from "../../../strings/M24";
import * as ui from "../../../strings/ui";
import { WORLD } from "../../constants";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { createStagePlate } from "../../plate";
import { loadRapier } from "../../rapier";
import { inBox, Tracker } from "../../tracker";
import type { MarbleHandle } from "../../types";
import { validateStages } from "../../validate";
import { stage } from "./index";

/** Stage-only headless harness: test arrivals are created at the pinned entry, never moved thereafter. */
async function harness() {
  const rapier = await loadRapier();
  const audio = new NullBackend();
  const rt = createRuntime({
    search: "?seed=24",
    stringModules: { "../strings/M24.ts": strings, "../strings/ui.ts": ui },
    uiRoot: document.createElement("div"),
    audioBackend: audio,
  });
  const root = new Group();
  const marbles: MarbleHandle[] = [];
  let passed = 0;
  const instance = stage.create({ rapier, rt, id: stage.id, root, rng: rt.rng.stream(stage.id),
    marbles: () => marbles, passCount: () => passed, laps: () => 0 });
  const freshWorld = () => {
    const world = new rapier.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = FIXED_DT;
    world.integrationParameters.lengthUnit = WORLD.lengthUnit;
    world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
    instance.build(world);
    return world;
  };
  return { rapier, rt, audio, root, marbles, instance, freshWorld, pass: () => { passed++; } };
}

describe("M24 Pinball field", () => {
  it.each([
    { x: -0.23, z: -4.125, y: 3.72, vx: 0.25, vz: 0.35 },
    { x: -0.23, z: -3.97, y: 3.75, vx: 0.55, vz: -0.1 },
    { x: -0.3381443, z: -3.8951018, y: 3.8834765, vx: 0, vz: 0 },
    { x: -1.28833, z: -4.06315, y: 3.81383, vx: -0.72, vz: -0.69 },
  ])("keeps an off-centre lower-field arrival supported at z=$z and guides it onto the exit rail", async ({ x, z, y, vx, vz }) => {
    const h = await harness();
    const world = h.freshWorld();
    const start = { x, y, z };
    const body = createMarbleBody(h.rapier, world, start);
    body.setLinvel({ x: vx, y: 0, z: vz }, true);
    h.marbles.push({ id: 0, body });
    const tracker = new Tracker([{ ...stage, holdZones: [] }], [start]);
    try {
      for (let tick = 0; tick < stageLayout(stage.id).budget / FIXED_DT; tick++) {
        h.instance.step(FIXED_DT);
        world.step();
        const position = body.translation();
        tracker.update((tick + 1) * FIXED_DT, [position], [body.linvel()]);
        if (tracker.passCount(stage.id) > 0) break;
        expect(stage.volumes.some(v => inBox(position, v)), JSON.stringify(position)).toBe(true);
      }
      expect(tracker.passCount(stage.id), JSON.stringify(body.translation())).toBe(1);
      expect(tracker.lostCount()).toBe(0);
      expect(tracker.stuckEvents()).toEqual([]);
      expect(tracker.portViolations()).toEqual([]);
    } finally { world.free(); h.rt.materials.dispose(); }
  });

  it("passes 50 worst-pattern arrivals at all port speeds, in budget, with no loss or sticking; reset replays deterministically", async () => {
    const start = performance.now();
    const h = await harness();
    const layout = stageLayout(stage.id);
    expect(layout.arrival).toEqual({ pattern: "single", group: 1, spread: 0, spacing: 2 });
    const run = () => {
      const world = h.freshWorld();
      const active = new Map<number, { start: number; tracker: Tracker }>();
      const results: { time: number; speed: number }[] = [];
      const interval = Math.round(layout.arrival.spacing / FIXED_DT);
      let arrivals = 0;
      let maxOccupancy = 0;
      try {
        for (let step = 0; step < (50 * layout.arrival.spacing + layout.worstCase) / FIXED_DT; step++) {
          const time = step * FIXED_DT;
          if (step % interval === 0 && arrivals < 50) {
            const id = arrivals++;
            const body = createMarbleBody(h.rapier, world, stage.entry.position);
            const speed = [0.3, 0.55, 0.8][id % 3] as number;
            body.setLinvel({ x: 0, y: 0, z: -speed }, true);
            h.marbles.push({ id, body });
            active.set(id, { start: time, tracker: new Tracker([{ ...stage, holdZones: [] }], [stage.entry.position]) });
          }
          maxOccupancy = Math.max(maxOccupancy, h.marbles.length);
          h.instance.step(FIXED_DT);
          world.step();
          for (let j = h.marbles.length - 1; j >= 0; j--) {
            const { id, body } = h.marbles[j] as MarbleHandle;
            const { start, tracker } = active.get(id)!;
            const elapsed = time + FIXED_DT - start;
            const p = body.translation();
            tracker.update(elapsed, [p], [body.linvel()]);
            expect(tracker.lostCount()).toBe(0);
            expect(tracker.stuckEvents()).toEqual([]);
            expect(elapsed, `marble ${id} transit: ${JSON.stringify(p)}`).toBeLessThanOrEqual(layout.budget);
            if (tracker.passCount(stage.id) === 1) {
              expect(tracker.portViolations()).toEqual([]);
              expect(Math.abs(p.z - stage.exit.position.z)).toBeLessThan(0.003);
              expect(Math.abs(p.y - stage.exit.position.y)).toBeLessThan(0.003);
              expect(Math.abs(body.linvel().y)).toBeLessThan(0.05);
              results.push({ time: elapsed, speed: tracker.passes()[0]!.speed });
              h.pass();
              // The receiving stage owns the marble after its measured forward crossing.
              world.removeRigidBody(body);
              h.marbles.splice(j, 1);
            } else {
              expect(stage.volumes.some(v => inBox(p, v)), `marble ${id} inside M24: ${JSON.stringify(p)}`).toBe(true);
            }
          }
        }
        expect(results).toHaveLength(50);
        expect(h.marbles).toHaveLength(0);
        expect(maxOccupancy).toBeLessThanOrEqual(layout.capacity);
        return results;
      } finally { world.free(); }
    };
    try {
      const first = run();
      expect(h.instance.metrics?.().bumperContacts).toBeGreaterThan(0);
      expect(h.audio.events.some(e => e.type === "impulse" && e.voice.preset === "bell")).toBe(true);
      h.instance.reset?.();
      expect(h.instance.metrics?.().bumperContacts).toBe(0);
      expect(run()).toEqual(first);
      expect(performance.now() - start).toBeLessThan(30_000);
    } finally { h.rt.materials.dispose(); }
  });

  it("conforms to pinned geometry, bilingual plates, synthesized sound, textured materials and shadows (R01, R07, R14, R16, R17)", async () => {
    validateStages([stage]);
    const layout = stageLayout(stage.id);
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    const h = await harness();
    const world = h.freshWorld();
    try {
      const meshes: Mesh[] = [];
      h.root.traverse(o => { if (o instanceof Mesh) meshes.push(o); });
      expect(meshes.filter(m => m.name.startsWith("bumper "))).toHaveLength(4);
      expect(meshes.filter(m => m.name.endsWith("automatic flipper"))).toHaveLength(2);
      const physicalBumpers: number[] = [];
      world.forEachCollider(collider => {
        if (collider.parent()?.isFixed() && collider.shapeType() === h.rapier.ShapeType.Cylinder) {
          const p = collider.translation();
          const mesh = meshes.find(m => m.name.startsWith("bumper ") && m.position.distanceTo(p) < 1e-6);
          expect(mesh, "each fixed bumper collider has a matching visible bumper").toBeDefined();
          physicalBumpers.push(collider.handle);
        }
      });
      expect(physicalBumpers).toHaveLength(4);
      const physicalFlippers: number[] = [];
      world.forEachRigidBody(body => {
        if (body.bodyType() === h.rapier.RigidBodyType.KinematicPositionBased) {
          const mesh = meshes.find(m => m.name.endsWith("automatic flipper") && m.position.distanceTo(body.translation()) < 1e-6);
          expect(mesh, "each driven flipper has a matching visible flipper").toBeDefined();
          expect(body.numColliders()).toBe(1);
          expect(body.collider(0).shapeType()).toBe(h.rapier.ShapeType.Cuboid);
          physicalFlippers.push(body.handle);
        }
      });
      expect(physicalFlippers).toHaveLength(2);
      for (const mesh of meshes) {
        expect(mesh.castShadow).toBe(true);
        const mat = mesh.material as MeshStandardMaterial;
        expect(mat.map).toBeTruthy();
        expect(mat.roughnessMap).toBeTruthy();
        expect(mat.bumpMap).toBeTruthy();
      }
      expect(new Set(meshes.map(m => (m.material as MeshStandardMaterial).name))).toEqual(new Set(["wood", "steel", "glass", "brass"]));
      const flipper = h.root.getObjectByName("left automatic flipper")!;
      const before = flipper.quaternion.clone();
      for (let i = 0; i < 30; i++) { h.instance.step(FIXED_DT); world.step(); }
      h.instance.sync?.();
      expect(flipper.quaternion.equals(before)).toBe(false);
      h.rt.audio.impulse(stage.exit.position, stage.sound.pass);
      expect(h.audio.events.some(e => e.type === "impulse" && e.voice.preset === "chime" && e.voice.pitch === 1.6)).toBe(true);
      const drawn: string[] = [];
      const context = { font: "", fillStyle: "", textAlign: "left", textBaseline: "top",
        measureText: (s: string) => ({ width: s.length * 10 }), clearRect() {}, fillRect() {},
        fillText: (s: string) => drawn.push(s) };
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
      const plate = createStagePlate(h.rt, stage.id, stage.plate, () => 0);
      expect(drawn).toContain("M24");
      expect(drawn.some(s => s.includes(strings.en.name))).toBe(true);
      h.rt.strings.setLang("es");
      expect(drawn.some(s => s.includes(strings.es.name))).toBe(true);
      expect(plate.group.children.filter(c => c instanceof Mesh)).toHaveLength(6);
      for (const lang of [strings.en, strings.es]) {
        expect(lang.placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
        expect(lang.placard.split(/\s+/).length).toBeLessThanOrEqual(80);
        expect(lang.summary.trim().length).toBeGreaterThan(0);
      }
    } finally { vi.restoreAllMocks(); world.free(); h.rt.materials.dispose(); }
  });
});
