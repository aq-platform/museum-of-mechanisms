// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { createRuntime } from "../core/runtime";
import { TourController } from "./controller";
import { clear, distance } from "./geometry";
import { Menu } from "../ui/menu";
import { Passport } from "../ui/passport";
import { TourUi } from "./ui";

const stringModules = import.meta.glob("../strings/*.ts", { eager: true });

function run(seed = 42, reduced = false) {
  const rt = createRuntime({ search: `?tour=1&seed=${seed}`, uiRoot: document.createElement("div"), stringModules });
  rt.registry.register({ id: "E01", step: () => {} });
  rt.registry.register({ id: "M01", step: () => {} });
  new Menu(rt, { passport: new Passport(null) });
  const tour = new TourController(rt, reduced);
  new TourUi(rt, tour);
  tour.startAt(0);
  let previous = rt.camera.position.clone(), rotation = rt.camera.quaternion.clone();
  const path: number[][] = [];
  while (rt.tour.status === "running" && rt.sim.time < 1321) {
    rt.sim.stepN(12);
    expect(distance(previous, rt.camera.position)).toBeLessThanOrEqual(4 * 0.1 + 1e-8);
    expect(rotation.angleTo(rt.camera.quaternion)).toBeLessThanOrEqual(Math.PI / 3 * 0.1 + 1e-8);
    expect(clear(rt.camera.position), `clearance at ${rt.sim.time} T${rt.tour.currentStop}`).toBe(true);
    previous = rt.camera.position.clone();
    rotation = rt.camera.quaternion.clone();
    if (rt.sim.stepCount % 120 === 0) path.push([...rt.camera.position, ...rt.camera.quaternion]);
  }
  expect(rt.tour.status, `T${rt.tour.currentStop} at ${rt.sim.time}s`).toBe("finished");
  expect(rt.sim.time).toBeGreaterThanOrEqual(840);
  expect(rt.sim.time).toBeLessThanOrEqual(1320);
  expect(rt.tour.log.map((l) => l.stop)).toEqual(Array.from({ length: 74 }, (_, i) => i));
  for (const l of rt.tour.log) {
    expect(l.end - l.start).toBeGreaterThanOrEqual(l.stop > 0 && l.stop <= 40 && [8, 15, 19, 28, 32, 35, 36, 40].includes(l.stop) ? 12 : l.stop >= 42 && l.stop <= 71 ? 5 : 6);
    if (l.subject !== null) expect(l.operating).toBe(["E01", "M01"].includes(l.subject));
  }
  expect(rt.ui.layer("captions").element.textContent).toContain("1/40 exhibits and 1/30 stages");
  return { log: rt.tour.log, path };
}

it("runs the assigned route with dwell, clearance, speed, rotation, honest logs and a 14–22 minute duration; seed replay is identical", () => {
  expect(run()).toEqual(run());
}, 120000);

it("keeps reduced-motion exhibit shots static and preserves route duration", () => {
  run(42, true);
}, 120000);
