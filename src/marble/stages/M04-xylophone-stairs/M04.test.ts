// @vitest-environment happy-dom
import type { RigidBody } from "@dimforge/rapier3d-deterministic-compat";
import { Group, Mesh } from "three";
import { describe, expect, it, vi } from "vitest";
import { fillerCircuit } from "../../../../tests/fixtures/filler";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import { FIXED_DT } from "../../../core/sim";
import * as strings from "../../../strings/M04";
import { GRAVITY, PORT_SPEED, STUCK_AFTER, STUCK_DISTANCE, WORLD } from "../../constants";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { addRail, RAIL_SEAT } from "../../rail";
import { inBox } from "../../tracker";
import { validateStages } from "../../validate";
import { stage } from "./index";
import { BAR_COUNT, SCALE, bars } from "./track";

const layout = stageLayout("M04");

async function fixture() {
  const rapier = await loadRapier();
  const backend = new NullBackend();
  const rt = createRuntime({ search: "?seed=4", audioBackend: backend,
    stringModules: { "../strings/M04.ts": strings }, uiRoot: document.createElement("div") });
  rt.audio.setListener(layout.entry.position);
  const root = new Group();
  const live = new Map<number, { body: RigidBody; entered: number; anchor: { x: number; y: number; z: number }; moved: number }>();
  const instance = stage.create({ rapier, rt, id: "M04", root, rng: rt.rng.stream("M04"),
    marbles: () => [...live].map(([id, m]) => ({ id, body: m.body })), passCount: () => 0, laps: () => 0 });
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = FIXED_DT;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  instance.build(world);
  // The receiving stage continues the standard rail through the shared exit port.
  addRail(rapier, world, [layout.exit.position, { ...layout.exit.position, z: layout.exit.position.z + 0.15 }]);
  return { rapier, backend, rt, root, live, instance, world };
}

describe("M04 Xylophone stairs", () => {
  it("conforms to the planned ports and standard filler circuit", () => {
    expect(stage.id).toBe("M04");
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(stage.holdZones).toBeUndefined();
    expect(stage.initialMarbles).toBeUndefined();
    expect(() => validateStages(fillerCircuit([stage]))).not.toThrow();
  });

  it("has eight descending bars whose lengths tune an ascending major scale", () => {
    const list = bars();
    expect(list).toHaveLength(BAR_COUNT);
    expect(SCALE).toHaveLength(BAR_COUNT);
    for (let i = 1; i < BAR_COUNT; i++) {
      expect(SCALE[i]).toBeGreaterThan(SCALE[i - 1]!);
      expect(list[i]!.length).toBeLessThan(list[i - 1]!.length);
      expect((list[0]!.length / list[i]!.length) ** 2).toBeCloseTo(SCALE[i]!, 6);
      expect(list[i]!.top.y).toBeLessThan(list[i - 1]!.top.y);
    }
  });

  it("conforms to R01, R07, R14, R16, R17 and provides R10/R28 summaries", async () => {
    const h = await fixture();
    try {
      for (const lang of ["en", "es"] as const) {
        h.rt.strings.setLang(lang);
        expect(h.rt.strings.get("M04", "name")).toBe(strings[lang].name);
        const words = h.rt.strings.get("M04", "placard").split(/\s+/).length;
        expect(words).toBeGreaterThanOrEqual(40);
        expect(words).toBeLessThanOrEqual(80);
        expect(h.rt.strings.get("M04", "summary")).toBeTruthy();
      }
      let meshes = 0;
      h.root.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        meshes++;
        expect(o.castShadow).toBe(true);
        expect(["brass", "wood", "steel"].map((k) => h.rt.materials.get(k as "brass"))).toContain(o.material);
      });
      expect(meshes).toBeGreaterThan(20);
      expect(Math.hypot(stage.plate.position.x, stage.plate.position.z)).toBeGreaterThan(3.4);
      h.rt.audio.impulse(stage.exit.position, stage.sound.pass);
      expect(h.backend.events.some((e) => e.type === "impulse" && e.voice.preset === "tick")).toBe(true);
    } finally {
      h.world.free();
    }
  });

  it("passes 50 worst-pattern arrivals through all eight sounding bars within budget and 30 s wall time", async () => {
    const started = performance.now();
    const h = await fixture();
    const wallNow = performance.now.bind(performance);
    let audioTime = 0;
    // Audio voices expire on simulated time during this accelerated headless run.
    const audioClock = vi.spyOn(performance, "now").mockImplementation(() => audioTime * 1000);
    let passed = 0;
    let created = 0;
    let occupancy = 0;
    const transits: number[] = [];
    expect(layout.arrival).toMatchObject({ pattern: "single", group: 1, spread: 0 });
    try {
      for (let tick = 0; tick < (50 * layout.arrival.spacing + layout.budget) / FIXED_DT && passed < 50; tick++) {
        const time = tick * FIXED_DT;
        audioTime = time;
        if (created < 50 && time >= created * layout.arrival.spacing) {
          const body = createMarbleBody(h.rapier, h.world, layout.entry.position);
          // Only the source sets initial velocity; all travel through M04 is gravity and collision.
          const speed = [PORT_SPEED.min, 0.55, PORT_SPEED.max][created % 3]!;
          body.setLinvel({ x: 0, y: 0, z: -speed }, true);
          body.setAngvel({ x: -speed / RAIL_SEAT, y: 0, z: 0 }, true);
          h.live.set(created++, { body, entered: time, anchor: { ...layout.entry.position }, moved: time });
        }
        occupancy = Math.max(occupancy, h.live.size);
        h.instance.step(FIXED_DT);
        h.world.step();
        for (const [id, m] of h.live) {
          const p = m.body.translation();
          if (Math.hypot(p.x - m.anchor.x, p.y - m.anchor.y, p.z - m.anchor.z) >= STUCK_DISTANCE) {
            m.anchor = { ...p };
            m.moved = time;
          }
          if (time - m.moved >= STUCK_AFTER) expect.fail(`marble ${id} stuck at ${time}`);
          if (time + FIXED_DT - m.entered > layout.budget) expect.fail(`marble ${id} exceeded transit budget at ${JSON.stringify(p)}`);
          if (p.z > layout.exit.position.z) {
            expect(Math.abs(p.x - layout.exit.position.x)).toBeLessThan(0.04);
            expect(Math.abs(p.y - layout.exit.position.y)).toBeLessThan(0.05);
            const v = m.body.linvel();
            expect(v.z).toBeGreaterThan(0);
            expect(Math.hypot(v.x, v.y, v.z)).toBeGreaterThanOrEqual(PORT_SPEED.min);
            expect(Math.hypot(v.x, v.y, v.z)).toBeLessThanOrEqual(PORT_SPEED.max);
            transits.push(time + FIXED_DT - m.entered);
            h.world.removeRigidBody(m.body);
            h.live.delete(id);
            passed++;
          } else if (!layout.volumes.some((box) => inBox(p, box))) {
            expect.fail(`marble ${id} outside M04 volume at ${time}: ${JSON.stringify(p)}`);
          }
        }
      }
      expect(passed).toBe(50);
      expect(h.live.size).toBe(0);
      expect(occupancy).toBeLessThanOrEqual(layout.capacity);
      expect(Math.max(...transits)).toBeLessThanOrEqual(layout.budget);
      expect(h.instance.metrics?.()).toEqual({ scales: 50, orderViolations: 0, strikes: new Array(BAR_COUNT).fill(50) });
      const notes = h.backend.events.flatMap((e) => e.type === "impulse" && e.voice.preset === "chime" ? [e.voice.pitch] : []);
      expect(notes).toEqual(Array.from({ length: 50 }, () => SCALE).flat());
      h.instance.reset?.();
      expect(h.instance.metrics?.()).toEqual({ scales: 0, orderViolations: 0, strikes: new Array(BAR_COUNT).fill(0) });
      expect(wallNow() - started).toBeLessThan(30_000);
    } finally {
      audioClock.mockRestore();
      h.world.free();
    }
  });
});
