// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { Group } from "three";
import { createRuntime } from "../../../core/runtime";
import { FIXED_DT } from "../../../core/sim";
import { GRAVITY, WORLD } from "../../constants";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { addRail } from "../../rail";
import { stageLayout } from "../../layout";
import { collectorBench } from "../M30-collector/fixture";
import { Tracker } from "../../tracker";
import { stage } from "./index";
import * as strings from "../../../strings/M29";
import * as ui from "../../../strings/ui";

it.each([0.3, 0.55, 0.72, 0.8])("accepts an unspun marble at %s m/s", async (speed) => {
  const rapier = await loadRapier();
  const rt = createRuntime({ search: "?seed=29", uiRoot: document.createElement("div"), stringModules: { "../strings/M29.ts": strings, "../strings/ui.ts": ui } });
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = FIXED_DT;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  const body = createMarbleBody(rapier, world, stage.entry.position);
  body.setLinvel({ x: 0, y: 0, z: speed }, true);
  const instance = stage.create({ rapier, rt, root: new Group(), id: stage.id, rng: rt.rng.stream(stage.id), marbles: () => [{ id: 0, body }], passCount: () => 0, laps: () => 0 });
  instance.build(world);
  addRail(rapier, world, [stage.exit.position, { ...stage.exit.position, x: stage.exit.position.x + 0.005 }, { ...stage.exit.position, x: stage.exit.position.x + 0.06, y: stage.exit.position.y - 0.03 }]);
  const tracker = new Tracker([{ id: stage.id, exit: stage.exit, volumes: stage.volumes, holdZones: [] }], [stage.entry.position]);
  let time = 0;
  while (time < 5 && tracker.passCount(stage.id) === 0) {
    instance.step(FIXED_DT);
    world.step();
    time += FIXED_DT;
    tracker.update(time, [body.translation()], [body.linvel()]);
  }
  expect(tracker.passCount(stage.id)).toBe(1);
  expect(time).toBeLessThanOrEqual(stageLayout("M29").worstCase);
  expect(tracker.portViolations()).toEqual([]);
  expect(instance.metrics?.()["strikes"]).toBe(1);
  world.free();
});


it("hands fifty paired marbles to the physical collector without losing or jamming them", async () => {
  const b = await collectorBench();
  // Replace the collector bench's upstream stand-in rail with M29's actual treadle and discharge.
  const support: number[] = [];
  b.world.forEachRigidBody((body) => {
    if (body.isFixed() && body.numColliders() === 2 && Math.abs(body.collider(0).translation().x - 3.3) < 1e-5) support.push(body.handle);
  });
  for (const handle of support) b.world.removeRigidBody(b.world.getRigidBody(handle));
  const rapier = await loadRapier();
  const instance = stage.create({ rapier, rt: b.rt, root: new Group(), id: stage.id,
    rng: b.rt.rng.stream(stage.id), marbles: () => b.balls.filter((ball) => !ball.done).map((ball) => ball.handle),
    passCount: () => 0, laps: () => b.laps });
  instance.build(b.world);
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
      instance.step(FIXED_DT);
      b.run(FIXED_DT);
    }
  };
  try {
    run(60);
    const arrival = stageLayout("M29").arrival;
    for (let pair = 0; pair < 25; pair++) {
      for (let j = 0; j < arrival.group; j++) {
        b.add(stage.entry.position);
        b.balls.at(-1)!.handle.body.setLinvel({ x: 0, y: 0, z: [0.3, 0.55, 0.72, 0.8][(pair * 2 + j) % 4] }, true);
        run(j === 0 ? arrival.spread : arrival.spacing - arrival.spread);
      }
    }
    run(stageLayout("M30").worstCase + stageLayout("M29").worstCase);
    const undelivered = b.balls.filter((ball) => !ball.done).map((ball) => ({
      id: ball.handle.id,
      position: { ...ball.handle.body.translation() },
      passes: ball.tracker.passes(),
      stuck: ball.tracker.stuckEvents(),
      lost: ball.tracker.lostMarbles(),
    }));
    expect(undelivered).toEqual([]);
    expect(b.balls.flatMap((ball) => ball.tracker.lostMarbles())).toEqual([]);
    expect(b.balls.flatMap((ball) => ball.tracker.stuckEvents())).toEqual([]);
    expect(b.balls.flatMap((ball) => ball.tracker.portViolations())).toEqual([]);
    expect(instance.metrics?.()["strikes"]).toBe(50);
    expect(b.laps).toBe(61);
  } finally { b.world.free(); }
});
