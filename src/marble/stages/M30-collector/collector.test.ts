// @vitest-environment happy-dom
import { Mesh, MeshStandardMaterial } from "three";
import { describe, expect, it, vi } from "vitest";
import { NullBackend } from "../../../audio/null-backend";
import { createHeadlessMachine } from "../../harness";
import { stageLayout } from "../../layout";
import { createStagePlate } from "../../plate";
import { validateStages } from "../../validate";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import { stage } from ".";
import * as strings from "../../../strings/M30";
import { collectorBench } from "./fixture";

const plan = stageLayout("M30");
const modules = { ...fillerStrings(), "../strings/M30.ts": strings };

describe("M30 collector and return", () => {
  it("accepts fifty paired returns at both port speed limits within the planned transit budget", async () => {
    const b = await collectorBench();
    try {
      // Startup is excluded from lap transit time by the layout contract.
      b.run(60);
      expect(plan.arrival.pattern).toBe("pair");
      for (let pair = 0; pair < 25; pair++) {
        for (let j = 0; j < plan.arrival.group; j++) {
          b.add(stage.entry.position, (pair + j) % 2 ? 0.3 : 0.8);
          b.run(j === 0 ? plan.arrival.spread : plan.arrival.spacing - plan.arrival.spread);
        }
      }
      b.run(plan.worstCase + 1);
      const result = b.balls.map((ball) => ({ initial: ball.initial, done: ball.done,
        lost: ball.tracker.lostMarbles(), stuck: ball.tracker.stuckEvents(),
        violations: ball.tracker.portViolations(),
        passes: ball.tracker.passes().filter((p) => p.stage === "M30") }));
      expect(result.filter((r) => !r.done)).toEqual([]);
      expect(result.flatMap((r) => r.lost)).toEqual([]);
      expect(result.flatMap((r) => r.stuck)).toEqual([]);
      expect(result.flatMap((r) => r.violations)).toEqual([]);
      expect(b.laps).toBe(61);
      expect(b.instance.metrics?.()).toMatchObject({ lapsCompleted: 61, queued: 0 });
      const returns = result.filter((r) => !r.initial);
      expect(returns).toHaveLength(50);
      // Ignore floating-point accumulation below a nanosecond in the fixed-step clock.
      expect(returns[0].passes[0].time).toBeLessThanOrEqual(plan.budget + 1e-9);
      for (const r of returns) {
        expect(r.passes).toHaveLength(1);
        expect(r.passes[0].time).toBeLessThanOrEqual(plan.worstCase);
      }
    } finally { b.world.free(); }
  });

  it("holds a returning marble behind its physical door until its three-minute lap period", async () => {
    const b = await collectorBench();
    try {
      b.run(60);
      const initial = b.balls[0];
      const release = initial.tracker.passes().find((event) => event.stage === "M30")!.time;
      // The bench removes delivered bodies. Reintroduce that identity at the inlet to model an early return.
      b.add(stage.entry.position, 0.55, false, initial.handle.id);
      const returned = b.balls.at(-1)!;
      b.run(20);
      expect(returned.done).toBe(false);
      expect(returned.tracker.passCount("M30")).toBe(0);
      expect(returned.tracker.lostMarbles()).toEqual([]);
      expect(returned.tracker.stuckEvents()).toEqual([]);
      b.run(release + 185 - b.time);
      expect(returned.done).toBe(true);
      const pass = returned.tracker.passes().find((event) => event.stage === "M30")!;
      expect(returned.start + pass.time - release).toBeGreaterThanOrEqual(180);
      expect(returned.start + pass.time - release).toBeLessThanOrEqual(185);
      expect(returned.tracker.portViolations()).toEqual([]);
    } finally { b.world.free(); }
  });

  it("conforms to R01, R07, R14, R16 and R17 and resets deterministically (R22)", async () => {
    const backend = new NullBackend();
    const h = await createHeadlessMachine({ stages: fillerCircuit([stage]), strings: modules,
      search: "?seed=30", audioBackend: backend });
    const draw = vi.fn();
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ({
      measureText: (text: string) => ({ width: text.length * 8 }), clearRect() {}, fillText: draw,
    })) as never);
    const plate = createStagePlate(h.rt, "M30", stage.plate, () => h.machine.laps());
    try {
      expect(() => validateStages(fillerCircuit([stage]))).not.toThrow();
      expect(stage.entry).toEqual(plan.entry);
      expect(stage.exit).toEqual(stageLayout("M01").entry);
      expect(stage.volumes).toEqual(plan.volumes);
      expect(stage.holdZones).toEqual(plan.holdZones);
      const names = new Set<string>();
      h.rt.scene.getObjectByName("M30")!.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        expect(object.castShadow).toBe(true);
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          expect(material).toBeInstanceOf(MeshStandardMaterial);
          expect((material as MeshStandardMaterial).map).not.toBeNull();
          names.add(material.name);
        }
      });
      expect([...names].sort()).toEqual(["brass", "glass", "steel", "wood"]);
      for (const lang of ["en", "es"] as const) {
        draw.mockClear();
        h.rt.strings.setLang(lang === "en" ? "es" : "en");
        h.rt.strings.setLang(lang);
        const text = draw.mock.calls.map((c) => c[0]).join(" ");
        expect(text).toContain("M30");
        expect(text).toContain(strings[lang].name);
        expect(h.rt.strings.get("M30", "summary")).toBe(strings[lang].summary);
        expect(strings[lang].placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
        expect(strings[lang].placard.split(/\s+/).length).toBeLessThanOrEqual(80);
      }
      h.rt.audio.setListener(stage.exit.position);
      h.rt.sim.run(3);
      const passes = h.machine.passes().filter((p) => p.stage === "M30");
      expect(passes).toHaveLength(1);
      expect(backend.events.some((e) => e.type === "impulse" && e.voice.preset === "chime" && e.voice.pitch === 0.72)).toBe(true);
      plate.update();
      expect(draw.mock.calls.some((c) => c[0] === "1")).toBe(true);
      expect(h.rt.registry.metrics("M30").lapsCompleted).toBe(h.machine.laps());
      const positions = h.machine.marbles();
      const meshes: Mesh[] = [];
      h.rt.scene.getObjectByName("M30")!.traverse((o) => { if (o instanceof Mesh) meshes.push(o); });
      h.rt.resetAll();
      expect(h.machine.laps()).toBe(0);
      expect(h.rt.registry.metrics("M30").queued).toBe(11);
      h.rt.sim.run(3);
      expect(h.machine.marbles()).toEqual(positions);
      expect(h.machine.passes().filter((p) => p.stage === "M30")).toEqual(passes);
      const rebuilt: Mesh[] = [];
      h.rt.scene.getObjectByName("M30")!.traverse((o) => { if (o instanceof Mesh) rebuilt.push(o); });
      expect(rebuilt).toEqual(meshes);
      expect(h.machine.stats().lost).toEqual([]);
      expect(h.machine.stats().stuckEvents).toEqual([]);
      expect(h.machine.stats().portViolations).toEqual([]);
    } finally {
      plate.dispose();
      canvas.mockRestore();
      h.machine.physics.free();
    }
  });
});
