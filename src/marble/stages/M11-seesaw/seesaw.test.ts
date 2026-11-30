// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Mesh } from "three";
import { createHeadlessMachine } from "../../harness";
import { createMarbleBody } from "../../marble-body";
import { stageLayout } from "../../layout";
import { inBox } from "../../tracker";
import { loadRapier } from "../../rapier";
import type { MarbleHandle } from "../../types";
import { validateStages } from "../../validate";
import * as strings from "../../../strings/M11";
import { stage } from "./index";

const plan = stageLayout("M11");

describe("M11 seesaw accumulator", () => {
  it("conforms to the fixed ports, volumes, bilingual placard, sound and material/shadow contract (R01 R07 R14 R16 R17)", async () => {
    validateStages([stage]);
    expect(stage.entry).toEqual(plan.entry);
    expect(stage.exit).toEqual(plan.exit);
    expect(stage.volumes).toEqual(plan.volumes);
    expect(stage.holdZones).toEqual(plan.holdZones);
    for (const lang of [strings.en, strings.es]) {
      expect(lang.placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
      expect(lang.placard.split(/\s+/).length).toBeLessThanOrEqual(80);
      expect(lang.summary.length).toBeGreaterThan(20);
    }
    expect(stage.sound.pass.preset).toBe("clank");
    const h = await createHeadlessMachine({ stages: [stage], strings: { "M11.ts": strings } });
    const group = h.rt.scene.getObjectByName("M11")!;
    const materials = new Set<string>();
    group.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      expect(o.castShadow).toBe(true);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        materials.add(m.name);
        expect("map" in m && m.map !== null).toBe(true);
      }
    });
    expect([...materials].sort()).toEqual(["brass", "glass", "steel", "wood"]);
    h.machine.physics.free();
  });

  it("holds two, tips only for three, releases 51 queued marbles in triples within budget, and resets", async () => {
    const start = performance.now();
    const rapier = await loadRapier();
    const marbles: MarbleHandle[] = [];
    const h = await createHeadlessMachine({
      stages: [{ ...stage, create: (ctx) => stage.create({ ...ctx, marbles: () => marbles }) }],
      strings: { "M11.ts": strings }, search: "?seed=11",
    });
    const arrivals = new Map<number, number>();
    const departures = new Map<number, number>();
    let time = 0;
    let next = 0;
    let tipped = 0;
    for (let step = 0; step < 120 * 112; step++) {
      time = step / 120;
      if (next < 51 && time >= next * plan.arrival.spacing) {
        const body = createMarbleBody(rapier, h.machine.physics, { x: 1.495, y: 6.6, z: 1.875 });
        body.setLinvel({ x: -[0.3, 0.55, 0.8][next % 3]!, y: 0, z: 0 }, true);
        marbles.push({ id: next, body });
        arrivals.set(next, time);
        next++;
      }
      h.rt.sim.stepN(1);
      const metrics = h.rt.registry.metrics("M11");
      tipped = Math.max(tipped, Number(metrics.batches));
      if (time < 4) { expect(metrics.angle).toBe(0); expect(departures.size).toBe(0); }
      for (const m of marbles) {
        const p = m.body.translation();
        if (departures.has(m.id)) continue;
        if (p.x < 0) {
          departures.set(m.id, time);
          expect(time - arrivals.get(m.id)!, `transit ${m.id}`).toBeLessThanOrEqual(plan.worstCase);
          expect(m.body.linvel().x, `exit speed ${m.id}`).toBeLessThanOrEqual(-0.3);
          expect(m.body.linvel().x, `exit speed ${m.id}`).toBeGreaterThanOrEqual(-0.8);
          // Remove a delivered marble from the isolated outlet, as the following stage would receive it.
          h.machine.physics.removeRigidBody(m.body);
        } else {
          expect(plan.volumes.some((v) => inBox(p, v)), `marble ${m.id} at ${time}: ${JSON.stringify(p)} metrics ${JSON.stringify(metrics)}`).toBe(true);
        }
      }
      // Delivered bodies are no longer queried by either the stage or this probe.
      for (let i = marbles.length - 1; i >= 0; i--) if (departures.has(marbles[i]!.id)) marbles.splice(i, 1);
    }
    expect(departures.size).toBe(51);
    expect(tipped).toBe(17);
    const transits = [...departures].map(([id, t]) => t - arrivals.get(id)!);
    expect(transits.reduce((sum, t) => sum + t, 0) / transits.length).toBeLessThanOrEqual(plan.budget);
    for (let i = 0; i < 51; i += 3) {
      expect(departures.get(i + 2)! - departures.get(i)!).toBeLessThanOrEqual(1);
      expect(departures.get(i)!).toBeGreaterThanOrEqual(arrivals.get(i + 2)!);
    }
    expect(h.rt.registry.isOperating("M11")).toBe(true);
    expect(h.rt.registry.metrics("M11").ready).toBe(true);
    h.rt.sim.resetAll();
    expect(h.rt.registry.metrics("M11")).toMatchObject({ batches: 0, collected: 0, angle: 0, ready: true });
    h.machine.physics.free();
    expect(performance.now() - start).toBeLessThan(30_000);
  });
});
