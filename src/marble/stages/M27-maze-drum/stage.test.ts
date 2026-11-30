// @vitest-environment happy-dom
import { Mesh, MeshStandardMaterial } from "three";
import { describe, expect, it, vi } from "vitest";
import { NullBackend } from "../../../audio/null-backend";
import { STAGES } from "../../../catalog";
import { createRuntime } from "../../../core/runtime";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import * as strings from "../../../strings/M27";
import * as ui from "../../../strings/ui";
import { createHeadlessMachine } from "../../harness";
import { MARBLE_COUNT } from "../../constants";
import { stageLayout } from "../../layout";
import { MarbleMachine } from "../../machine";
import { createMarbleBody } from "../../marble-body";
import { addRail } from "../../rail";
import { loadRapier } from "../../rapier";
import { inBox, Tracker } from "../../tracker";
import { validateStages } from "../../validate";
import { path, stage } from "./index";

const modules = { "M27.ts": strings, "ui.ts": ui };

describe("M27 maze drum", () => {
  it("transfers marbles through M27 and a complete filler circuit without losses or port violations", async () => {
    const h = await createHeadlessMachine({
      stages: fillerCircuit([stage]),
      strings: { ...fillerStrings(STAGES.filter(s => s.id !== stage.id).map(s => s.id)), ...modules },
      search: "?seed=27",
    });
    try {
      h.rt.sim.run(120);
      const stats = h.machine.stats();
      expect(stats.time).toBeCloseTo(120, 3);
      expect(h.machine.marbles()).toHaveLength(MARBLE_COUNT);
      expect(stats.lost).toEqual([]);
      expect(stats.stuckEvents).toEqual([]);
      expect(stats.portViolations).toEqual([]);
      for (const { id } of STAGES) {
        expect(h.rt.registry.isOperating(id), `${id} operating`).toBe(true);
        expect(stats.passCounts[id], `${id} passes`).toBeGreaterThan(0);
      }
      expect(stats.laps).toBeGreaterThan(0);
    } finally {
      h.machine.physics.free();
      h.rt.materials.dispose();
    }
  });

  it.each([0.1, stageLayout("M27").arrival.spread])("carries 50 paired arrivals %s s apart through the baffles within budget", async (spread) => {
    const wallStart = performance.now();
    const layout = stageLayout("M27");
    const h = await createHeadlessMachine({ stages: [stage], strings: modules, search: "?seed=27" });
    const rapier = await loadRapier();
    // The receiving rail is test apparatus. Test marbles are born at the entry,
    // and removed only after an actual forward crossing of the exit plane.
    addRail(rapier, h.machine.physics, [stage.exit.position, { ...stage.exit.position, z: 0.3 }]);
    // Cross sections through both bends and the final descent distinguish a
    // journey through the baffled rail from a shortcut straight to the outlet.
    const guides = [path[10]!, path[20]!, path[30]!];
    const active: {
      body: ReturnType<typeof createMarbleBody>;
      tracker: Tracker;
      entered: number;
      nextGuide: number;
      previous: { x: number; y: number; z: number };
    }[] = [];
    let created = 0;
    let passed = 0;
    let maxOccupancy = 0;
    try {
      for (let step = 0; step < 120 * 105; step++) {
        const time = step / 120;
        if (created < 50 && time >= Math.floor(created / layout.arrival.group) * layout.arrival.spacing + (created % layout.arrival.group) * spread) {
          const p = stage.entry.position;
          const body = createMarbleBody(rapier, h.machine.physics, p);
          // Exercise both separating pairs and faster followers catching slower leaders.
          const leadSpeed = Math.floor(created / layout.arrival.group) % 2 ? 0.3 : 0.8;
          const followSpeed = leadSpeed === 0.3 ? 0.8 : 0.3;
          body.setLinvel({ x: 0, y: 0, z: created % 2 ? followSpeed : leadSpeed }, true);
          active.push({ body, entered: time, tracker: new Tracker([{ ...stage, holdZones: [] }], [p]), nextGuide: 0, previous: p });
          created++;
          maxOccupancy = Math.max(maxOccupancy, active.length);
        }
        h.rt.sim.stepN(1);
        for (let i = active.length - 1; i >= 0; i--) {
          const m = active[i]!;
          const position = m.body.translation();
          const guide = guides[m.nextGuide];
          if (guide && m.previous.z < guide.z && position.z >= guide.z) {
            const fraction = (guide.z - m.previous.z) / (position.z - m.previous.z);
            const x = m.previous.x + fraction * (position.x - m.previous.x);
            const y = m.previous.y + fraction * (position.y - m.previous.y);
            expect(Math.hypot(x - guide.x, y - guide.y)).toBeLessThan(0.025);
            m.nextGuide++;
          }
          m.previous = position;
          m.tracker.update(time - m.entered + 1 / 120, [position], [m.body.linvel()]);
          expect(m.tracker.lostCount()).toBe(0);
          expect(m.tracker.stuckEvents()).toEqual([]);
          expect(time - m.entered).toBeLessThanOrEqual(layout.budget);
          if (m.tracker.passCount("M27") > 0) {
            expect(m.nextGuide).toBe(guides.length);
            expect(m.tracker.portViolations()).toEqual([]);
            passed++;
            h.machine.physics.removeRigidBody(m.body);
            active.splice(i, 1);
          } else {
            // Stronger than the one-second lost threshold: stay inside at every step.
            expect(stage.volumes.some(v => inBox(m.body.translation(), v))).toBe(true);
          }
        }
      }
      expect(passed).toBe(50);
      expect(active).toHaveLength(0);
      expect(maxOccupancy).toBeLessThanOrEqual(layout.capacity);
      expect(performance.now() - wallStart).toBeLessThan(30_000);
    } finally {
      h.machine.physics.free();
    }
  });

  it("conforms to the M27 ports, bilingual plates, synthesized sound, shadows and textured materials (R01 R07 R14 R16 R17)", async () => {
    const drawn: string[] = [];
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      measureText: (s: string) => ({ width: s.length * 10 }),
      clearRect() {}, fillRect() {}, fillText: (s: string) => drawn.push(s),
    } as unknown as CanvasRenderingContext2D);
    const backend = new NullBackend();
    const rt = createRuntime({ search: "?seed=27", stringModules: modules, uiRoot: document.createElement("div"), audioBackend: backend });
    const machine = new MarbleMachine(rt, await loadRapier(), [stage]);
    try {
      expect(() => validateStages([stage])).not.toThrow();
      expect(stage.entry).toEqual(stageLayout("M27").entry);
      expect(stage.exit).toEqual(stageLayout("M27").exit);
      for (const p of path) expect(stage.volumes.some(v => inBox(p, v))).toBe(true);
      expect(drawn).toContain("M27");
      expect(drawn.join(" ")).toContain(strings.en.name);
      rt.strings.setLang("es");
      expect(drawn.join(" ")).toContain(strings.es.name);
      for (const lang of [strings.en, strings.es]) {
        expect(lang.placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
        expect(lang.placard.split(/\s+/).length).toBeLessThanOrEqual(80);
        expect(lang.summary).not.toMatch(/[\r\n]/);
      }
      const root = rt.scene.getObjectByName("M27")!;
      let meshes = 0;
      root.traverse(o => {
        if (!(o instanceof Mesh) || o.parent?.name === "M27 plate") return;
        meshes++;
        expect(o.castShadow).toBe(true);
        expect(o.material).toBeInstanceOf(MeshStandardMaterial);
        expect((o.material as MeshStandardMaterial).map).toBeTruthy();
      });
      expect(meshes).toBeGreaterThan(10);
      rt.audio.impulse(stage.exit.position, stage.sound.pass);
      expect(backend.events.some(e => e.type === "impulse" && e.voice.preset === "clank")).toBe(true);
      const drum = rt.scene.getObjectByName("M27 open rotating drum")!;
      rt.sim.run(2);
      rt.sim.sync(() => true);
      const pose = drum.quaternion.clone();
      expect(rt.registry.metrics("M27")["drumAngle"]).toBeCloseTo(0.4);
      rt.resetAll();
      rt.sim.sync(() => true);
      expect(drum.quaternion.equals(pose)).toBe(false);
      rt.sim.run(2);
      rt.sim.sync(() => true);
      expect(drum.quaternion.toArray()).toEqual(pose.toArray());
    } finally {
      machine.physics.free();
      canvas.mockRestore();
    }
  });
});
