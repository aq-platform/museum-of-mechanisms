// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { Mesh } from "three";
import { createHeadlessMachine } from "../../harness";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { RAIL_SEAT } from "../../rail";
import { inBox, Tracker } from "../../tracker";
import { stageLayout } from "../../layout";
import type { MarbleHandle } from "../../types";
import * as strings from "../../../strings/M03";
import { fillerStrings } from "../../../../tests/fixtures/filler";
import { stage } from "./index";

const modules = { ...fillerStrings([]), "../strings/M03.ts": strings };

it("M03 sends 50 fixed-seed, five-second arrivals alternately left/right and rejoins within budget", async () => {
  const started = performance.now();
  const marbles: MarbleHandle[] = [];
  const h = await createHeadlessMachine({ stages: [{ ...stage, create: (ctx) => stage.create({ ...ctx, marbles: () => marbles }) }], strings: modules, search: "?seed=3" });
  // Count the stage's own calls: the engine's wall-clock voice limit would drop sounds when the test runs fast.
  const impulse = vi.spyOn(h.rt.audio, "impulse");
  const rapier = await loadRapier();
  const layout = stageLayout("M03");
  expect(layout.arrival).toEqual({ pattern: "single", group: 1, spread: 0, spacing: 5 });
  const routes: number[] = [];
  let passes = 0;
  for (let i = 0; i < 50; i++) {
    expect(h.rt.registry.metrics("M03")).toMatchObject({ carried: -1, nextSide: i % 2 === 0 ? -1 : 1 });
    const body = createMarbleBody(rapier, h.machine.physics, stage.entry.position);
    // Test-injected arrivals are outside MarbleMachine's initial population, so
    // feed their physical poses through the same tracker used by the circuit.
    const tracker = new Tracker([{ ...stage, holdZones: [] }], [body.translation()]);
    const speed = [0.3, 0.55, 0.8][i % 3]!;
    body.setLinvel({ x: 0, y: 0, z: speed }, true);
    // Exercise both sliding injections and rolling arrivals from the upstream
    // rail, at every entry speed and on both alternating branches.
    if (Math.floor(i / 3) % 2 === 1) body.setAngvel({ x: speed / RAIL_SEAT, y: 0, z: 0 }, true);
    marbles.push({ id: i, body });
    let passed = false;
    let route: number | undefined;
    for (let tick = 0; tick < layout.arrival.spacing * 120; tick++) {
      h.rt.sim.stepN(1);
      if (passed) continue;
      const p = body.translation();
      tracker.update((tick + 1) / 120, [p], [body.linvel()]);
      if (p.z < 0) {
        expect(Math.abs(p.x - stage.exit.position.x)).toBeLessThan(0.02);
        expect(Math.abs(p.y - stage.exit.position.y)).toBeLessThan(0.02);
        expect((tick + 1) / 120).toBeLessThanOrEqual(layout.budget);
        expect(-body.linvel().z).toBeGreaterThanOrEqual(0.3);
        expect(-body.linvel().z).toBeLessThanOrEqual(0.8);
        passed = true;
        h.machine.physics.removeRigidBody(body);
        marbles.pop();
      } else {
        expect(layout.volumes.some((v) => inBox(p, v)), `marble ${i} escaped at ${JSON.stringify(p)}`).toBe(true);
        // Compare the actual marble position to the centre line half way down the drop.
        if (route === undefined && p.y < 9.86) route = Math.sign(p.x - 2.2625);
      }
    }
    expect(passed, `marble ${i} did not exit; metrics ${JSON.stringify(h.rt.registry.metrics("M03"))}`).toBe(true);
    expect(tracker.passCount("M03")).toBe(1);
    expect(tracker.lostMarbles()).toEqual([]);
    expect(tracker.stuckEvents()).toEqual([]);
    expect(tracker.portViolations()).toEqual([]);
    passes += tracker.passCount("M03");
    routes.push(route!);
  }
  expect(passes).toBe(50);
  expect(routes).toEqual(Array.from({ length: 50 }, (_, i) => i % 2 === 0 ? -1 : 1));
  expect(h.rt.registry.metrics("M03")).toMatchObject({ left: 25, right: 25 });
  expect(impulse).toHaveBeenCalledTimes(50);
  for (const [, options] of impulse.mock.calls) expect(options.preset).toBe("clank");
  h.rt.resetAll();
  expect(h.rt.registry.metrics("M03")).toEqual({ left: 0, right: 0, nextSide: -1, carried: -1 });
  expect(performance.now() - started).toBeLessThan(30_000);
  h.machine.physics.free();
});

it("M03 stage conformance: R01, R07, R14, R16, R17, bilingual summaries R10/R28", async () => {
  for (const lang of [strings.en, strings.es]) {
    expect(lang.placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
    expect(lang.placard.split(/\s+/).length).toBeLessThanOrEqual(80);
    expect(lang.name.length).toBeGreaterThan(0);
    expect(lang.summary.length).toBeGreaterThan(0);
  }
  expect(Object.keys(strings.en)).toEqual(Object.keys(strings.es));
  expect(stage.entry).toEqual(stageLayout("M03").entry);
  expect(stage.exit).toEqual(stageLayout("M03").exit);
  expect(stage.volumes).toEqual(stageLayout("M03").volumes);
  expect(stage.sound.pass).toEqual({ preset: "clank", pitch: 1.35, gain: 0.65 });
  const h = await createHeadlessMachine({ stages: [stage], strings: modules });
  const materials = new Set<string>();
  h.rt.scene.getObjectByName("M03")!.traverse((object) => {
    if (object instanceof Mesh) {
      expect(object.castShadow).toBe(true);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material.name);
        expect(material).toHaveProperty("map");
        expect(material.map).toBeTruthy();
      }
    }
  });
  expect([...materials].sort()).toEqual(["brass", "glass", "steel", "wood"]);
  h.machine.physics.free();
});
