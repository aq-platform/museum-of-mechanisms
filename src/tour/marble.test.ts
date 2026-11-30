// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { createHeadlessMachine } from "../marble/harness";
import { inBox } from "../marble/tracker";
import { STAGE_LAYOUT } from "../marble/layout";
import { fillerCircuit, fillerStrings } from "../../tests/fixtures/filler";
import { TourController } from "./controller";
import { Menu } from "../ui/menu";
import { Passport } from "../ui/passport";
import { TourUi } from "./ui";
import { clear, distance } from "./geometry";
import { stageShot } from "./marble";
import { overviewShot, pose } from "./planner";

it("T42–T71 frame complete reservations at both aspects from clear camera positions", () => {
  for (const stage of STAGE_LAYOUT) {
    const shot = stageShot(stage);
    expect(clear(shot.position), stage.id).toBe(true);
    for (const aspect of [4 / 3, 16 / 9]) {
      const camera = new PerspectiveCamera(shot.fov, aspect, 0.1, 500);
      camera.position.copy(shot.position);
      camera.lookAt(shot.target.x, shot.target.y, shot.target.z);
      camera.updateMatrixWorld();
      for (const v of stage.volumes) for (const x of [v.min.x, v.max.x]) for (const y of [v.min.y, v.max.y]) for (const z of [v.min.z, v.max.z]) {
        const p = new Vector3(x, y, z).project(camera);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y)), stage.id).toBeLessThanOrEqual(0.8);
        expect(Math.abs(p.z)).toBeLessThan(1);
      }
    }
  }
});

// A complete physics-driven flight needs a generous wall-clock allowance on slow CI CPUs.
it("harness: every stage sees a marble within 20 s; T72 projects the same marble for a full circuit within camera limits", async () => {
  const { rt, machine } = await createHeadlessMachine({ stages: fillerCircuit(), strings: fillerStrings(), search: "?seed=42" });
  const controller = new TourController(rt, false);
  new Menu(rt, { passport: new Passport(null) });
  new TourUi(rt, controller);
  rt.camera.position.copy(overviewShot(0, false).position);
  rt.camera.quaternion.copy(pose(overviewShot(0, false)).rotation);
  controller.startAt(41);
  let previous = rt.camera.position.clone(), rotation = rt.camera.quaternion.clone();
  let followId: number | undefined;
  let lastStage: string | null = null;
  const visited = new Set<string>();
  const missing = new Map<number, number>();
  let maxMissing = 0;
  const observed = new Map<number, number[]>();
  const entries: number[] = [];
  let stages = new Map(machine.marbles().map((m) => [m.id, m.stage]));
  rt.sim.afterStep.on(() => {
    const marbles = machine.marbles();
    if (marbles.some((m) => m.stage === "M01" && stages.get(m.id) !== "M01")) entries.push(rt.sim.time);
    stages = new Map(marbles.map((m) => [m.id, m.stage]));
    const stop = rt.tour.currentStop!;
    if (stop >= 42 && stop <= 71 && marbles.some((m) => STAGE_LAYOUT[stop - 42]!.volumes.some((v) => inBox(m.position, v)))) {
      const times = observed.get(stop) ?? [];
      times.push(rt.sim.time);
      observed.set(stop, times);
    }
  });
  while (rt.tour.currentStop !== 73 && rt.sim.time < 1500) {
    rt.sim.stepN(12);
    expect(distance(previous, rt.camera.position)).toBeLessThanOrEqual(0.4 + 1e-8);
    expect(rotation.angleTo(rt.camera.quaternion)).toBeLessThanOrEqual(Math.PI / 30 + 1e-8);
    expect(clear(rt.camera.position), `T${rt.tour.currentStop}`).toBe(true);
    previous.copy(rt.camera.position); rotation.copy(rt.camera.quaternion);
    const stop = rt.tour.currentStop!;
    const log = rt.tour.log.at(-1);
    if (log && log.stop >= 42 && log.stop <= 71) {
      expect(log.end - log.start).toBeGreaterThanOrEqual(5 - 1e-8);
      expect(log.end - log.start).toBeLessThanOrEqual(20.01);
    }
    if (stop === 72 && controller.followStage !== null) {
      if (followId === undefined) followId = controller.followedMarble!;
      expect(controller.followedMarble).toBe(followId);
      const marble = machine.marbles()[followId]!;
      if (marble.stage !== null) visited.add(marble.stage);
      rt.camera.updateMatrixWorld();
      for (const aspect of [4 / 3, 16 / 9]) {
        rt.camera.aspect = aspect; rt.camera.updateProjectionMatrix();
        const p = new Vector3().copy(marble.position).project(rt.camera);
        if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || Math.abs(p.z) > 1) missing.set(aspect, (missing.get(aspect) ?? 0) + 0.1);
        else missing.set(aspect, 0);
        maxMissing = Math.max(maxMissing, missing.get(aspect)!);
      }
      if (lastStage !== marble.stage) {
        rt.frames.emit({ dt: 0, frame: 1 });
        expect(rt.ui.layer("captions").element.textContent).toContain(marble.stage);
        lastStage = marble.stage;
      }
    }
  }
  expect(rt.tour.currentStop).toBe(73);
  expect([...visited]).toEqual(STAGE_LAYOUT.map((s) => s.id));
  const first = rt.tour.log.find((l) => l.stop === 42)!;
  expect(entries.some((t) => Math.abs(t - first.start) < 0.15), "T42 starts on M01 entry").toBe(true);
  for (const log of rt.tour.log.filter((l) => l.stop >= 42 && l.stop <= 71)) {
    expect(observed.get(log.stop)?.some((t) => t >= log.start && t <= log.end && t - log.start <= 20), `marble during T${log.stop} dwell`).toBe(true);
  }
  expect(maxMissing).toBeLessThanOrEqual(1);
  machine.physics.free();
}, 300000);
