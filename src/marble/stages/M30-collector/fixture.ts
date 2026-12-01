import { Group } from "three";
import { createRuntime } from "../../../core/runtime";
import { FIXED_DT } from "../../../core/sim";
import { GRAVITY, WORLD } from "../../constants";
import { createMarbleBody } from "../../marble-body";
import { loadRapier } from "../../rapier";
import { addRail } from "../../rail";
import { stageLayout } from "../../layout";
import { Tracker } from "../../tracker";
import type { MarbleHandle, Vec3Like } from "../../types";
import { stage } from ".";
import * as strings from "../../../strings/M30";
import * as ui from "../../../strings/ui";

/** Isolated physical inlet/outlet bench: only the test introduces marbles and removes them after delivery. */
export async function collectorBench() {
  const rapier = await loadRapier();
  const rt = createRuntime({ search: "?seed=30", uiRoot: document.createElement("div"),
    stringModules: { "../strings/M30.ts": strings, "../strings/ui.ts": ui } });
  const root = new Group();
  const world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = FIXED_DT;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  let time = 0;
  let laps = 0;
  const balls: { handle: MarbleHandle; tracker: Tracker; start: number; initial: boolean; done: boolean }[] = [];
  const instance = stage.create({ rapier, rt, root, id: "M30", rng: rt.rng.stream("M30"),
    marbles: () => balls.filter((b) => !b.done).map((b) => b.handle), passCount: () => laps, laps: () => laps });
  // Supply the upstream support that the adjoining M29 rail provides in the complete machine.
  addRail(rapier, world, [{ ...stage.entry.position, x: stage.entry.position.x - 0.2 }, stage.entry.position]);
  instance.build(world);
  const add = (position: Vec3Like, velocity = 0, initial = false, id = balls.length) => {
    const body = createMarbleBody(rapier, world, position);
    body.setLinvel({ x: velocity, y: 0, z: 0 }, true);
    const tracker = new Tracker(["M29", "M30", "M01"].map((id) => {
      const p = stageLayout(id);
      return { id, exit: p.exit, volumes: p.volumes, holdZones: p.holdZones ?? [] };
    }), [position], (event) => {
      if (event.stage === "M30") {
        laps++;
        rt.audio.impulse(stage.exit.position, stage.sound.pass);
      }
    });
    balls.push({ handle: { id, body }, tracker, start: time, initial, done: false });
  };
  stage.initialMarbles?.forEach((p) => add(p, 0, true));
  const run = (seconds: number) => {
    for (let n = 0; n < Math.round(seconds / FIXED_DT); n++) {
      instance.step(FIXED_DT);
      world.step();
      time += FIXED_DT;
      for (const b of balls) {
        if (b.done) continue;
        const p = b.handle.body.translation();
        b.tracker.update(time - b.start, [p], [b.handle.body.linvel()]);
        if (b.tracker.passCount("M30") > 0 && p.z < 0.6) {
          b.done = true;
          world.removeRigidBody(b.handle.body);
        }
      }
    }
    instance.sync?.();
  };
  return { rt, root, world, instance, balls, add, run, get time() { return time; }, get laps() { return laps; } };
}
