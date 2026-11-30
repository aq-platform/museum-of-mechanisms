// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { createRuntime } from "../core/runtime";
import { createHook } from "../core/hook";
import { TourController } from "./controller";
import { TourUi } from "./ui";
import { Menu } from "../ui/menu";
import { Passport } from "../ui/passport";
import { system } from "../systems/tour";
import type { AppContext } from "../core/boot";
import { exhibitShot, frameExhibit } from "./geometry";
import { system as interfaceSystem } from "../systems/interface";
import { system as playerSystem } from "../systems/player";
import { PLINTHS, DIRECTORY_BOARD } from "../layout";

afterEach(() => vi.restoreAllMocks());

const stringModules = import.meta.glob("../strings/*.ts", { eager: true });
function setup(search = "") {
  const rt = createRuntime({ search, stringModules, uiRoot: document.createElement("div") });
  new Menu(rt, { passport: new Passport(null) });
  return rt;
}

it("menu and lobby launch the tour; controls and keys pause, navigate continuously, set global speed and exit", () => {
  const rt = setup();
  const controller = new TourController(rt, false);
  new TourUi(rt, controller);
  const button = (name: string) => rt.ui.layer("tour").element.querySelector<HTMLButtonElement>(`[data-action=${name}]`)!;
  const start = rt.ui.layer("menu").element.querySelector<HTMLButtonElement>("[data-action=start]")!;
  expect(start.textContent).toBe("Guided tour");
  start.click();
  expect(rt.mode.state.name).toBe("tour");
  const initial = rt.camera.position.clone();
  rt.sim.run(1);
  expect(rt.camera.position.equals(initial)).toBe(false);
  button("pause").click();
  const paused = rt.camera.position.clone();
  rt.sim.run(3);
  expect(rt.camera.position.equals(paused)).toBe(true);
  expect(rt.tour.status).toBe("paused");
  expect(button("pause").textContent).toBe("Resume");
  rt.shortcuts.dispatch({ key: " " }, "down");
  expect(rt.tour.status).toBe("running");
  for (const speed of [1, 2, 4]) {
    button(`speed${speed}`).click();
    expect(rt.sim.timeScale).toBe(speed);
    rt.sim.setTimeScale(0.5);
    rt.shortcuts.dispatch({ key: String(speed) }, "down");
    expect(rt.sim.timeScale).toBe(speed);
  }
  button("next").click();
  expect(rt.tour.currentStop).toBe(1);
  expect(rt.camera.position.equals(paused)).toBe(true);
  rt.sim.run(20);
  button("previous").click();
  expect(rt.tour.currentStop).toBe(0);
  rt.shortcuts.dispatch({ key: "ArrowRight" }, "down");
  expect(rt.tour.currentStop).toBe(1);
  rt.shortcuts.dispatch({ key: "ArrowLeft" }, "down");
  expect(rt.tour.currentStop).toBe(0);
  expect(rt.ui.layer("tour").element.querySelectorAll(".mm-tour-stops span")).toHaveLength(74);
  const beforeExit = rt.camera.position.clone();
  button("exit").click();
  expect(rt.mode.state.name).toBe("free");
  rt.sim.run(1);
  expect(rt.camera.position.equals(beforeExit)).toBe(true);
  rt.camera.position.set(DIRECTORY_BOARD.x + 2, 1.9, DIRECTORY_BOARD.z);
  rt.frames.emit({ dt: 0, frame: 1 });
  const lobby = rt.ui.layer("tour").element.querySelector<HTMLButtonElement>(".mm-tour-lobby")!;
  expect(lobby.hidden).toBe(false);
  lobby.click();
  expect(rt.tour.status).toBe("running");
  expect(createHook(rt).goTo("T42")).toBe(false);
  for (const b of [start, lobby, ...rt.ui.layer("tour").element.querySelectorAll("button")]) {
    expect(b.tabIndex).toBe(0);
    expect(b.textContent!.length).toBeGreaterThan(0);
  }
  expect(document.getElementById("mm-tour-style")!.textContent).toContain(":focus-visible");
  rt.resetAll();
  expect(rt.tour.status).toBe("idle");
  expect(rt.tour.log).toEqual([]);
}, 120000);

it("URL launch with record keeps only captions, translates captions and exposes the live hook", () => {
  const rt = setup("?tour=1&record=1&seed=17");
  system.init(rt as AppContext);
  expect(createHook(rt).tour.currentStop).toBe(0);
  const boardDirection = rt.camera.position.clone().set(DIRECTORY_BOARD.x, DIRECTORY_BOARD.centreY, DIRECTORY_BOARD.z).sub(rt.camera.position).normalize();
  expect(rt.camera.getWorldDirection(rt.camera.position.clone()).dot(boardDirection)).toBeCloseTo(1);
  expect(rt.ui.layer("tour").visible).toBe(false);
  expect(rt.ui.layer("menu").visible).toBe(false);
  expect(rt.ui.layer("captions").visible).toBe(true);
  expect(rt.ui.layer("captions").element.textContent).toContain("Lobby");
  rt.strings.setLang("es");
  expect(rt.ui.layer("captions").element.textContent).toContain("Vestíbulo");
}, 120000);

it("logs mid-dwell status loss honestly, triggers one showpiece action, and freezes reduced-motion shots", () => {
  const rt = setup();
  const exploded = vi.fn();
  rt.registry.register({ id: "E08", step: () => {}, onTourDwell: exploded });
  const controller = new TourController(rt, true);
  new TourUi(rt, controller);
  controller.startAt(8);
  rt.sim.run(60);
  expect(exploded).toHaveBeenCalledTimes(1);
  // Restart at its shot to isolate the full dwell and status change.
  const shot = exhibitShot(frameExhibit(PLINTHS[7]!), 0, true);
  rt.camera.position.copy(shot.position);
  controller.startAt(8);
  rt.sim.run(1);
  const position = rt.camera.position.clone();
  rt.sim.run(2);
  expect(rt.camera.position.equals(position)).toBe(true);
  rt.registry.setPaused("E08", true);
  rt.frames.emit({ dt: 0, frame: 1 });
  expect(rt.ui.layer("captions").element.textContent).toContain("Not operating");
  rt.sim.run(30);
  expect(rt.tour.log.find((l) => l.subject === "E08")!.operating).toBe(false);
}, 120000);

it("Escape hands the current tour camera position and orientation to free roam", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => new Proxy({}, { get: () => () => ({ width: 10 }) })) as never);
  const rt = setup();
  const canvas = document.createElement("canvas");
  const ctx = { ...rt, view: { renderer: { domElement: canvas } } } as AppContext;
  playerSystem.init(ctx);
  interfaceSystem.init(ctx);
  system.init(ctx);
  rt.tour.startAt(0);
  rt.sim.run(3);
  const position = rt.camera.position.clone();
  const look = rt.camera.quaternion.clone();
  rt.shortcuts.dispatch({ key: "Escape" }, "down");
  expect(rt.mode.state.name).toBe("free");
  expect(rt.visitor.pose.x).toBeCloseTo(position.x);
  expect(rt.visitor.pose.z).toBeCloseTo(position.z);
  expect(rt.camera.position.equals(position)).toBe(true);
  expect(rt.camera.quaternion.angleTo(look)).toBe(0);
}, 120000);
