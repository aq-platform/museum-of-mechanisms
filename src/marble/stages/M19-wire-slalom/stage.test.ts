// @vitest-environment happy-dom
import { Mesh } from "three";
import { describe, expect, it } from "vitest";
import { NullBackend } from "../../../audio/null-backend";
import { fillerStrings } from "../../../../tests/fixtures/filler";
import * as strings from "../../../strings/M19";
import { FIXED_DT } from "../../../core/sim";
import { createHeadlessMachine } from "../../harness";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { inBox, Tracker } from "../../tracker";
import { validateStages } from "../../validate";
import { stage } from "./index";
import { banks, layout, path, turnEnds } from "./track";

const modules = { "../../../strings/M19.ts": strings };

describe("M19 wire slalom", () => {
  it("makes its framework pass sound when a marble exits (R07)", async () => {
    const backend = new NullBackend();
    // A test-only launcher supplies an initial velocity; M19 only touches the marble by collisions.
    let launched = false;
    const launcher = {
      ...stage,
      id: "M13",
      initialMarbles: [stage.entry.position],
      holdZones: stage.volumes,
      create: () => ({
        build() {},
        step() {
          if (launched) return;
          h.machine.physics.bodies.forEach((body) => {
            if (body.isDynamic()) body.setLinvel({ x: 0, y: 0, z: 0.55 }, true);
          });
          launched = true;
        },
      }),
    };
    const h = await createHeadlessMachine({ stages: [launcher, stage], strings: { ...fillerStrings(["M13"]), ...modules }, audioBackend: backend });
    h.rt.audio.setListener(stage.exit.position);
    h.rt.sim.run(4.9);
    expect(h.machine.passCount("M19")).toBe(1);
    expect(h.machine.stats().lost).toEqual([]);
    expect(backend.events.some((e) => e.type === "impulse" && e.voice.pitch === stage.sound.pass.pitch)).toBe(true);
    h.machine.physics.free();
  });
  it("passes 50 seeded worst-case arrivals through every banked turn within budget", async () => {
    const started = performance.now();
    const h = await createHeadlessMachine({ stages: [stage], strings: modules, search: "?seed=19" });
    const rapier = await loadRapier();
    const transits: number[] = [];
    const speeds: number[] = [];
    const active: { body: ReturnType<typeof createMarbleBody>; tracker: Tracker; start: number; turn: number }[] = [];
    let launched = 0;
    for (let tick = 0; tick < 120 * 110; tick++) {
      const time = tick * FIXED_DT;
      if (launched < 50 && time >= launched * layout.arrival.spacing) {
        const body = createMarbleBody(rapier, h.machine.physics, stage.entry.position);
        const speed = [0.3, 0.55, 0.8][launched % 3]!;
        body.setLinvel({ x: 0, y: 0, z: speed }, true);
        const tracker = new Tracker([{ ...stage, holdZones: [] }], [stage.entry.position]);
        active.push({ body, tracker, start: time, turn: 0 });
        launched++;
      }
      h.rt.sim.run(FIXED_DT);
      for (let i = active.length - 1; i >= 0; i--) {
        const m = active[i]!;
        const p = m.body.translation();
        const transit = h.rt.sim.time - m.start;
        m.tracker.update(transit, [p], [m.body.linvel()]);
        const end = path[turnEnds[m.turn] ?? -1];
        if (end && Math.hypot(p.x - end.x, p.y - end.y, p.z - end.z) < 0.08) m.turn++;
        expect(m.tracker.lostCount(), JSON.stringify(p)).toBe(0);
        expect(m.tracker.stuckEvents()).toEqual([]);
        if (m.tracker.passCount("M19") > 0) {
          expect(m.turn).toBe(4);
          transits.push(transit);
          speeds.push(m.tracker.passes()[0]!.speed);
          h.machine.physics.removeRigidBody(m.body);
          active.splice(i, 1);
        } else {
          expect(transit, JSON.stringify({ p, v: m.body.linvel(), turn: m.turn })).toBeLessThan(layout.budget);
        }
      }
    }
    expect(transits).toHaveLength(50);
    expect(Math.max(...transits)).toBeLessThanOrEqual(layout.budget);
    expect(speeds.every((s) => s >= 0.3 && s <= 0.8), JSON.stringify(speeds)).toBe(true);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(30_000);
    console.info(`M19: ${transits.length} passes; max transit ${Math.max(...transits).toFixed(3)} s; exit speeds ${Math.min(...speeds).toFixed(3)}–${Math.max(...speeds).toFixed(3)} m/s; wall ${(elapsed / 1000).toFixed(3)} s`);
    h.machine.physics.free();
  });

  it("conforms to M19 ports, materials, shadows and bilingual text (R01, R14, R16, R17, R28)", async () => {
    expect(() => validateStages([stage])).not.toThrow();
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(turnEnds).toHaveLength(4);
    expect(banks[0]).toBe(0);
    expect(banks.at(-1)).toBe(0);
    expect(path[0]).toMatchObject(stage.entry.position);
    expect(path.at(-1)).toMatchObject(stage.exit.position);
    for (const [a, b, port] of [
      [path[0]!, path[1]!, stage.entry],
      [path.at(-2)!, path.at(-1)!, stage.exit],
    ] as const) {
      expect(b.y).toBe(a.y);
      expect(Math.atan2(b.z - a.z, b.x - a.x)).toBeCloseTo(port.heading);
    }
    let start = 1;
    turnEnds.forEach((end, turn) => {
      const roll = banks.slice(start + 1, end);
      expect(roll.length).toBeGreaterThan(0);
      expect(roll.every((angle) => angle * (turn % 2 === 0 ? -1 : 1) > 0)).toBe(true);
      expect(banks[start]).toBeCloseTo(0);
      expect(banks[end]).toBeCloseTo(0);
      start = end;
    });
    expect(path.every((p) => stage.volumes.some((box) => inBox(p, box)))).toBe(true);
    for (const lang of [strings.en, strings.es]) {
      expect(lang.placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
      expect(lang.placard.split(/\s+/).length).toBeLessThanOrEqual(80);
      expect(lang.summary).not.toMatch(/\n/);
      expect(lang.summary.length).toBeGreaterThan(0);
    }
    const h = await createHeadlessMachine({ stages: [stage], strings: modules });
    const materials = (["steel", "brass", "wood", "glass"] as const).map((name) => h.rt.materials.get(name));
    let meshes = 0;
    h.rt.scene.getObjectByName("M19")!.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      meshes++;
      expect(materials).toContain(object.material);
      expect(object.castShadow).toBe(true);
    });
    expect(meshes).toBeGreaterThanOrEqual(4);
    h.machine.physics.free();
  });
});
