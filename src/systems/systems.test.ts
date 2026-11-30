// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collectSystems } from "../core/boot";
import type { AppContext } from "../core/boot";
import { createRuntime } from "../core/runtime";
import { LOBBY, VISITOR_START, hallToWorld } from "../layout";
import * as ui from "../strings/ui";

const modules = import.meta.glob(["./building.ts", "./player.ts"], { eager: true });
const systemModules = modules;

function context(search = ""): AppContext {
  const rt = createRuntime({ search, stringModules: { "../strings/ui.ts": ui }, uiRoot: document.createElement("div") });
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { setPointerCapture: () => undefined });
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
  return { ...rt, view: { renderer: { domElement: canvas }, start: () => undefined } } as unknown as AppContext;
}

async function boot(search = ""): Promise<AppContext> {
  const ctx = context(search);
  for (const s of collectSystems(systemModules)) await s.init(ctx);
  return ctx;
}

function frame(ctx: AppContext, seconds: number): void {
  for (let t = 0; t < seconds; t += 1 / 60) ctx.frames.emit({ dt: 1 / 60, frame: 0 });
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => new Proxy({}, { get: () => () => ({ width: 10 }) })) as never);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("systems/building.ts and systems/player.ts", () => {
  it("start in order: the building before the player", () => {
    expect(collectSystems(systemModules).map((s) => s.name)).toEqual(["building", "player"]);
  });

  it("adds a keyboard-reachable day and night button that switches the lighting", async () => {
    const ctx = await boot();
    const button = ctx.ui.layer("daynight").element.querySelector("button") as HTMLButtonElement;
    expect(button.dataset.action).toBe("toggle-daynight");
    expect(button.dataset.night).toBe("false");
    expect(button.textContent).toBe("Day");
    expect(button.getAttribute("aria-label")).toContain("Day");
    button.click();
    expect(button.dataset.night).toBe("true");
    expect(button.textContent).toBe("Night");
    ctx.strings.setLang("es");
    expect(button.textContent).toBe("Noche");
    button.click();
    expect(button.dataset.night).toBe("false");
    expect(button.textContent).toBe("Día");
  });

  it("hides the day and night button with ?record=1", async () => {
    const ctx = await boot("?tour=1&record=1");
    expect(ctx.ui.layer("daynight").visible).toBe(false);
  });

  it("walks the camera with W, A, S and D", async () => {
    const ctx = await boot();
    const start = ctx.camera.position.clone();
    ctx.shortcuts.dispatch({ key: "w" }, "down");
    frame(ctx, 1);
    ctx.shortcuts.dispatch({ key: "w" }, "up");
    const moved = ctx.camera.position.clone().sub(start);
    expect(moved.length()).toBeGreaterThan(2.5);
    expect(moved.dot({ x: -Math.sin(VISITOR_START.yaw), y: 0, z: -Math.cos(VISITOR_START.yaw) } as never)).toBeGreaterThan(2.5);
    const at = ctx.camera.position.clone();
    frame(ctx, 0.5);
    expect(ctx.camera.position.distanceTo(at)).toBeLessThan(1e-9);
    ctx.shortcuts.dispatch({ key: "a" }, "down");
    frame(ctx, 0.5);
    ctx.shortcuts.dispatch({ key: "a" }, "up");
    expect(ctx.camera.position.distanceTo(at)).toBeGreaterThan(1);
    expect(ctx.camera.position.y).toBeCloseTo(1.7, 9);
  });

  it("does not move the camera outside Free roam", async () => {
    const ctx = await boot();
    ctx.mode.tour();
    ctx.camera.position.set(3, 4, 5);
    ctx.shortcuts.dispatch({ key: "w" }, "down");
    frame(ctx, 1);
    expect(ctx.camera.position.toArray()).toEqual([3, 4, 5]);
  });

  it("takes over from a camera left in mid-air and settles it onto the floor below", async () => {
    const ctx = await boot();
    ctx.mode.tour();
    ctx.camera.position.set(0, 9, 8);
    ctx.camera.lookAt(0, 9, 0);
    ctx.mode.free();
    frame(ctx, 4);
    expect(ctx.camera.position.y).toBeCloseTo(1.7, 5);
    expect(ctx.camera.position.z).toBeCloseTo(8, 5);
    // Looking the way the tour looked.
    expect(ctx.camera.getWorldDirection(new (ctx.camera.position.constructor as new () => typeof ctx.camera.position)()).z).toBeLessThan(-0.99);
  });

  it("walks to a clicked floor point, and ignores a click on a wall", async () => {
    const ctx = await boot();
    const canvas = ctx.view.renderer.domElement;
    ctx.visitor.pose.pitch = -0.6;
    frame(ctx, 0.1);
    ctx.scene.updateMatrixWorld(true);
    ctx.camera.updateMatrixWorld(true);
    const click = (x: number, y: number): void => {
      canvas.dispatchEvent(new MouseEvent("pointerdown", { button: 0, clientX: x, clientY: y }));
      canvas.dispatchEvent(new MouseEvent("pointerup", { button: 0, clientX: x, clientY: y }));
    };
    click(400, 450);
    expect(ctx.visitor.walking).toBe(true);
    ctx.visitor.cancelWalk();
    // From the lobby, look at the rotunda wall beside the doorway: the floor of the rotunda lies behind it.
    const spot = hallToWorld(LOBBY, 30, 7);
    Object.assign(ctx.visitor.pose, { x: spot.x, z: spot.z, yaw: Math.atan2(spot.x, spot.z), pitch: -0.1 });
    frame(ctx, 0.1);
    ctx.scene.updateMatrixWorld(true);
    ctx.camera.updateMatrixWorld(true);
    click(400, 300);
    expect(ctx.visitor.walking).toBe(false);
  });

  it("turns the view when dragging, and does not walk after a drag", async () => {
    const ctx = await boot();
    const canvas = ctx.view.renderer.domElement;
    const yaw = ctx.visitor.pose.yaw;
    canvas.dispatchEvent(new MouseEvent("pointerdown", { button: 0, clientX: 400, clientY: 300 }));
    canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 460, clientY: 300 }));
    canvas.dispatchEvent(new MouseEvent("pointerup", { button: 0, clientX: 460, clientY: 300 }));
    expect(ctx.visitor.pose.yaw).toBeLessThan(yaw);
    expect(ctx.visitor.walking).toBe(false);
  });
});
