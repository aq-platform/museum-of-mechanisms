// @vitest-environment happy-dom
import { expect, it } from "vitest";
import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { Group } from "three";
import { createRuntime } from "../../../core/runtime";
import { GRAVITY, WORLD, PORT_SPEED } from "../../constants";
import { stageLayout } from "../../layout";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { addRail } from "../../rail";
import { inBox } from "../../tracker";
import { fillerStrings } from "../../../../tests/fixtures/filler";
import * as strings from "../../../strings/M10";
import { stage } from "./index";

it("M10 passes 50 queued arrivals within its budget using only screw contact", async () => {
  const started = performance.now();
  const rapier = await loadRapier();
  const rt = createRuntime({ search: "?seed=10", stringModules: { ...fillerStrings(), "../strings/M10.ts": strings }, uiRoot: document.createElement("div") });
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = 1 / 120;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  const active: { body: RAPIER.RigidBody; id: number; entered: number }[] = [];
  const instance = stage.create({ rapier, rt, id: "M10", root: new Group(), rng: rt.rng.stream("M10"), marbles: () => active, passCount: () => 0, laps: () => 0 });
  instance.build(world);
  addRail(rapier, world, [stage.exit.position, { x: 1, y: 6.6, z: 1.875 }]);
  const layout = stageLayout("M10");
  expect(layout.arrival).toEqual({ pattern: "queued", group: 1, spread: 0, spacing: 2 });
  let created = 0;
  const transit: number[] = [];
  try {
    for (let tick = 0; tick < 120 * 110; tick++) {
      const time = tick / 120;
      if (created < 50 && tick % (120 * layout.arrival.spacing) === 0) {
        const body = createMarbleBody(rapier, world, stage.entry.position);
        const speed = [PORT_SPEED.min, PORT_SPEED.max, 0.55][created % 3];
        body.setLinvel({ x: 0, y: 0, z: speed }, true);
        active.push({ body, id: created++, entered: time });
      }
      instance.step(1 / 120);
      world.step();
      for (let i = active.length - 1; i >= 0; i--) {
        const marble = active[i];
        const p = marble.body.translation();
        if (p.x < stage.exit.position.x) {
          const speed = marble.body.linvel();
          expect(p.y, `marble ${marble.id} exit height`).toBeCloseTo(6.6, 1);
          expect(Math.abs(p.z - 1.875)).toBeLessThan(0.04);
          const velocity = Math.hypot(speed.x, speed.y, speed.z);
          expect(velocity, `marble ${marble.id} exit speed`).toBeGreaterThanOrEqual(PORT_SPEED.min);
          expect(velocity, `marble ${marble.id} exit speed`).toBeLessThanOrEqual(PORT_SPEED.max);
          transit.push(time - marble.entered);
          world.removeRigidBody(marble.body);
          active.splice(i, 1);
        } else {
          expect(stage.volumes.some(v => inBox(p, v)), `marble ${marble.id} lost at ${time}: ${JSON.stringify(p)}`).toBe(true);
          expect(time - marble.entered, `marble ${marble.id} overdue at ${JSON.stringify(p)}`).toBeLessThanOrEqual(layout.budget);
        }
      }
      expect(active.length).toBeLessThanOrEqual(layout.capacity);
      if (transit.length === 50) break;
    }
    expect(transit).toHaveLength(50);
    expect(Math.max(...transit)).toBeLessThanOrEqual(layout.budget);
    expect(performance.now() - started).toBeLessThan(30_000);
  } finally { world.free(); }
});
