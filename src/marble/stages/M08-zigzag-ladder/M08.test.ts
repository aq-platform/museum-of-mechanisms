// @vitest-environment happy-dom
import type { RigidBody } from "@dimforge/rapier3d-deterministic-compat";
import { Group, Mesh } from "three";
import { describe, expect, it, vi } from "vitest";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import { NullBackend } from "../../../audio/null-backend";
import { createRuntime } from "../../../core/runtime";
import { FIXED_DT } from "../../../core/sim";
import * as strings from "../../../strings/M08";
import { GRAVITY, PORT_SPEED, STUCK_AFTER, STUCK_DISTANCE, WORLD } from "../../constants";
import { stageLayout } from "../../layout";
import { createHeadlessMachine } from "../../harness";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { addRail, RAIL_SEAT } from "../../rail";
import { inBox } from "../../tracker";
import { validateStages } from "../../validate";
import type { StageModule } from "../../types";
import { stage } from "./index";
import { RAMP_COUNT, TRACK, laneX, rampDir, ramps } from "./track";

const layout = stageLayout("M08");

async function fixture() {
  const rapier = await loadRapier();
  const backend = new NullBackend();
  const rt = createRuntime({ search: "?seed=8", audioBackend: backend,
    stringModules: { "../strings/M08.ts": strings }, uiRoot: document.createElement("div") });
  rt.audio.setListener(layout.entry.position);
  const root = new Group();
  const live = new Map<number, { body: RigidBody; entered: number; anchor: { x: number; y: number; z: number }; moved: number }>();
  const instance = stage.create({ rapier, rt, id: "M08", root, rng: rt.rng.stream("M08"),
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

describe("M08 Zigzag ladder", () => {
  // Owner decision (PR #93): full-circuit conservation is reported in COMPLETION.md, not gated. With the real M07 this
  // run still loses marble 9 (checked 2026-12-01), so it stays skipped until the circuit conserves marbles.
  it.skip("accepts the real vortex funnel's handoff without backing up or stalling on the entrance rail", async () => {
    // M13's filler seats its marble mid-path and lets it circulate at once; the real M13 holds that marble until the first
    // arrival, so its 12th pass of M08 comes later (about 190 s). That timing belongs to M13's own tests.
    const built = Object.values(import.meta.glob<StageModule>("../*/index.ts", { eager: true })).map((m) => m.stage).filter((s) => s.id !== "M13");
    const h = await createHeadlessMachine({
      stages: fillerCircuit(built),
      strings: { ...fillerStrings(), "../strings/M08.ts": strings },
      search: "?seed=1",
    });
    try {
      // The circulating marble initially seated in M13 reaches M08 after the magazine's eleven marbles.
      // In the original inlet it settled on the level rail and was reported stuck at 148.45 s.
      h.rt.sim.run(150);
      const stats = h.machine.stats();
      expect(stats.lost).toEqual([]);
      expect(stats.stuckEvents).toEqual([]);
      expect(stats.portViolations).toEqual([]);
      expect(stats.passCounts["M08"]).toBeGreaterThanOrEqual(12);
    } finally {
      h.machine.physics.free();
    }
  });

  it("conforms to the planned ports and standard filler circuit", () => {
    expect(stage.id).toBe("M08");
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(stage.holdZones).toBeUndefined();
    expect(stage.initialMarbles).toBeUndefined();
    expect(() => validateStages(fillerCircuit([stage]))).not.toThrow();
  });

  it("has six ramps in lanes from the entry to the exit, each running the opposite way and lower than the last", () => {
    const list = ramps();
    expect(list).toHaveLength(RAMP_COUNT);
    expect(list[0]!.x).toBeCloseTo(layout.entry.position.x, 9);
    expect(list[RAMP_COUNT - 1]!.x).toBeCloseTo(layout.exit.position.x, 9);
    expect(laneX(1)).toBeCloseTo(layout.entry.position.x - TRACK.pitch, 9);
    for (let i = 0; i < RAMP_COUNT; i++) {
      const r = list[i]!;
      expect(r.dir).toBe(rampDir(i));
      expect(Math.sign(r.to.z - r.from.z)).toBe(r.dir);
      expect(r.to.y).toBeLessThan(r.from.y);
      if (i > 0) {
        expect(r.dir).toBe(-list[i - 1]!.dir);
        expect(r.from.y).toBeLessThan(list[i - 1]!.to.y);
      }
    }
    expect(list[RAMP_COUNT - 1]!.to.y).toBeGreaterThan(layout.exit.position.y);
  });

  it("conforms to R01, R07, R14, R16, R17 and provides R10/R28 summaries", async () => {
    const h = await fixture();
    try {
      for (const lang of ["en", "es"] as const) {
        h.rt.strings.setLang(lang);
        expect(h.rt.strings.get("M08", "name")).toBe(strings[lang].name);
        const words = h.rt.strings.get("M08", "placard").split(/\s+/).length;
        expect(words).toBeGreaterThanOrEqual(40);
        expect(words).toBeLessThanOrEqual(80);
        expect(h.rt.strings.get("M08", "summary")).toBeTruthy();
      }
      let meshes = 0;
      h.root.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        meshes++;
        expect(o.castShadow).toBe(true);
        expect(["brass", "wood", "steel", "glass"].map((k) => h.rt.materials.get(k as "brass"))).toContain(o.material);
      });
      expect(meshes).toBeGreaterThan(20);
      expect(Math.hypot(stage.plate.position.x, stage.plate.position.z)).toBeGreaterThan(3.4);
      h.rt.audio.impulse(stage.exit.position, stage.sound.pass);
      expect(h.backend.events.some((e) => e.type === "impulse" && e.voice.preset === "tick")).toBe(true);
    } finally {
      h.world.free();
    }
  });

  it("passes 50 worst-pattern arrivals down all six ramps within budget and 30 s wall time", async () => {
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
          // Only the source sets initial velocity; all travel through M08 is gravity and collision.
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
          if (time - m.moved >= STUCK_AFTER) expect.fail(`marble ${id} stuck at ${time} ${JSON.stringify(p)}`);
          if (time + FIXED_DT - m.entered > layout.budget) expect.fail(`marble ${id} exceeded transit budget at ${JSON.stringify(p)} ${JSON.stringify(h.instance.metrics?.())}`);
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
            expect.fail(`marble ${id} outside M08 volume at ${time}: ${JSON.stringify(p)}`);
          }
        }
      }
      expect(passed).toBe(50);
      expect(h.live.size).toBe(0);
      expect(occupancy).toBeLessThanOrEqual(layout.capacity);
      expect(Math.max(...transits)).toBeLessThanOrEqual(layout.budget);
      expect(h.instance.metrics?.()).toEqual({ ladders: 50, orderViolations: 0, rampsRun: new Array(RAMP_COUNT).fill(50) });
      expect(h.backend.events.filter((e) => e.type === "impulse" && e.voice.preset === "clank").length).toBeGreaterThanOrEqual(50 * RAMP_COUNT);
      h.instance.reset?.();
      expect(h.instance.metrics?.()).toEqual({ ladders: 0, orderViolations: 0, rampsRun: new Array(RAMP_COUNT).fill(0) });
      expect(wallNow() - started).toBeLessThan(30_000);
    } finally {
      audioClock.mockRestore();
      h.world.free();
    }
  });
});
