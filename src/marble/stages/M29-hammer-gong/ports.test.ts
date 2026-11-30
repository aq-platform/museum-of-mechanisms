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

