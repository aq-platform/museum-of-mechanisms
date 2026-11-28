// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collectSystems } from "../core/boot";
import type { AppContext } from "../core/boot";
import { createRuntime } from "../core/runtime";
import { cameraPosition, exhibitFocus } from "../interface/focus";
import { stationOf } from "../interface/stations";
import { DIRECTORY_BOARD, PLINTHS, VISITOR_START } from "../layout";

const systemModules = import.meta.glob(["./building.ts", "./player.ts", "./interface.ts"], { eager: true });
const stringModules = import.meta.glob("../strings/*.ts", { eager: true });

function context(search = ""): AppContext {
  const rt = createRuntime({ search, stringModules, uiRoot: document.createElement("div") });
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

let frameNumber = 0;
function frames(ctx: AppContext, seconds: number): void {
  for (let t = 0; t < seconds - 1e-9; t += 1 / 60) ctx.frames.emit({ dt: 1 / 60, frame: ++frameNumber });
}

const markers = (ctx: AppContext): HTMLButtonElement[] => [...ctx.ui.layer("minimap").element.querySelectorAll<HTMLButtonElement>("button.mm-marker")];

beforeEach(() => {
  frameNumber = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => new Proxy({}, { get: () => () => ({ width: 10 }) })) as never);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("systems/interface.ts: the minimap (R09)", () => {
  it("starts after the building and the player, and shows 40 exhibits, 30 stages and the visitor", async () => {
    expect(collectSystems(systemModules).map((s) => s.name)).toEqual(["building", "player", "interface"]);
    const ctx = await boot();
    const all = markers(ctx);
    expect(all).toHaveLength(70);
    expect(all.filter((m) => m.dataset.kind === "exhibit")).toHaveLength(40);
    expect(all.filter((m) => m.dataset.kind === "stage")).toHaveLength(30);
    expect(new Set(all.map((m) => m.dataset.id)).size).toBe(70);
    expect(ctx.ui.layer("minimap").element.querySelector(".mm-visitor")).not.toBeNull();
    // Each marker is a real button, so the keyboard reaches it and it has a name.
    for (const m of all) expect(m.getAttribute("aria-label")).toMatch(/^Walk to [EM]\d\d /);
  });

  it("follows the registry: not operating until built, then running, then paused", async () => {
    const ctx = await boot();
    const m = (id: string): HTMLButtonElement => markers(ctx).find((b) => b.dataset.id === id) as HTMLButtonElement;
    expect(m("E05").dataset.status).toBe("notOperating");
    ctx.registry.register({ id: "E05", step: () => undefined });
    ctx.registry.register({ id: "M12", step: () => undefined });
    frames(ctx, 0.3);
    expect(m("E05").dataset.status).toBe("running");
    expect(m("M12").dataset.status).toBe("running");
    expect(m("E06").dataset.status).toBe("notOperating");
    ctx.registry.setPaused("E05", true);
    frames(ctx, 0.3);
    expect(m("E05").dataset.status).toBe("paused");
    expect(m("E05").title).toContain("Paused");
    ctx.strings.setLang("es");
    expect(m("E05").title).toContain("En pausa");
  });

  it("walks the visitor to the marker that is clicked, exhibit or stage", async () => {
    const ctx = await boot();
    const click = (id: string): void => (markers(ctx).find((b) => b.dataset.id === id) as HTMLButtonElement).click();
    click("E20");
    expect(ctx.visitor.walking).toBe(true);
    frames(ctx, 40);
    const e20 = stationOf("E20") as { x: number; z: number };
    expect(ctx.visitor.walking).toBe(false);
    expect(Math.hypot(ctx.visitor.pose.x - e20.x, ctx.visitor.pose.z - e20.z)).toBeLessThan(0.6);
    click("M17");
    frames(ctx, 40);
    const m17 = stationOf("M17") as { x: number; z: number };
    expect(Math.hypot(ctx.visitor.pose.x - m17.x, ctx.visitor.pose.z - m17.z)).toBeLessThan(0.6);
  });

  it("walks from Inspect too: it returns to Free roam, lands, then walks", async () => {
    const ctx = await boot("?exhibit=E07");
    frames(ctx, 0.5);
    expect(ctx.mode.state.name).toBe("inspect");
    (markers(ctx).find((b) => b.dataset.id === "E30") as HTMLButtonElement).click();
    expect(ctx.mode.state.name).toBe("free");
    frames(ctx, 1);
    expect(ctx.visitor.walking).toBe(true);
    frames(ctx, 60);
    const e30 = stationOf("E30") as { x: number; z: number };
    expect(Math.hypot(ctx.visitor.pose.x - e30.x, ctx.visitor.pose.z - e30.z)).toBeLessThan(0.6);
  });

  it("shows where the visitor stands and which way they face, and hides during the tour", async () => {
    const ctx = await boot();
    frames(ctx, 0.2);
    const visitor = ctx.ui.layer("minimap").element.querySelector(".mm-visitor") as HTMLElement;
    const before = visitor.style.left;
    ctx.shortcuts.dispatch({ key: "w" }, "down");
    frames(ctx, 1);
    ctx.shortcuts.dispatch({ key: "w" }, "up");
    expect(visitor.style.left).not.toBe("");
    expect(visitor.style.top).not.toBe("");
    expect(before).not.toBe("");
    const nav = ctx.ui.layer("minimap").element.querySelector("nav") as HTMLElement;
    expect(nav.hidden).toBe(false);
    ctx.mode.tour();
    frames(ctx, 0.1);
    expect(nav.hidden).toBe(true);
  });
});

describe("systems/interface.ts: the directory board (R10)", () => {
  it("hangs a board in the lobby and lists all 70 items with their summaries and status", async () => {
    const ctx = await boot();
    const board = ctx.scene.getObjectByName("directory board");
    expect(board).toBeDefined();
    expect(board?.position.x).toBeCloseTo(DIRECTORY_BOARD.x, 9);
    const panel = ctx.ui.layer("directory").element.querySelector("section") as HTMLElement;
    const rows = [...panel.querySelectorAll("li")];
    expect(rows).toHaveLength(70);
    const e01 = rows.find((r) => r.dataset.id === "E01") as HTMLElement;
    expect(e01.textContent).toContain("Anchor escapement and pendulum");
    expect(e01.textContent).toContain("A pendulum paces an anchor escapement");
    expect(e01.dataset.status).toBe("notOperating");
    expect(e01.textContent).toContain("Not operating");
  });

  it("opens the panel only in Free roam near the board", async () => {
    const ctx = await boot();
    const panel = ctx.ui.layer("directory").element.querySelector("section") as HTMLElement;
    frames(ctx, 0.2);
    expect(panel.hidden).toBe(true);
    ctx.visitor.enterAt({ x: DIRECTORY_BOARD.x + 2, z: DIRECTORY_BOARD.z, eyeY: 1.7, yaw: 0 });
    frames(ctx, 0.5);
    expect(panel.hidden).toBe(false);
    ctx.mode.tour();
    frames(ctx, 0.2);
    expect(panel.hidden).toBe(true);
  });

  it("updates a row when an item is built, paused or changes language, and lists an unbuilt item as not operating", async () => {
    const ctx = await boot();
    const row = (id: string): HTMLElement => ctx.ui.layer("directory").element.querySelector(`li[data-id="${id}"]`) as HTMLElement;
    ctx.registry.register({ id: "M04", step: () => undefined });
    frames(ctx, 0.3);
    expect(row("M04").dataset.status).toBe("running");
    expect(row("M04").textContent).toContain("Running");
    expect(row("M05").dataset.status).toBe("notOperating");
    ctx.registry.setPaused("M04", true);
    frames(ctx, 0.3);
    expect(row("M04").dataset.status).toBe("paused");
    ctx.strings.setLang("es");
    expect(row("M04").textContent).toContain("En pausa");
    expect(row("E01").textContent).toContain("péndulo");
    // Its walk button works.
    (row("E10").querySelector("button") as HTMLButtonElement).click();
    expect(ctx.visitor.walking).toBe(true);
  });

  it("redraws the board only when a status changes", async () => {
    const ctx = await boot();
    const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
    frames(ctx, 1);
    const idle = spy.mock.calls.length;
    ctx.registry.register({ id: "E02", step: () => undefined });
    frames(ctx, 0.3);
    expect(spy.mock.calls.length).toBe(idle + 1);
  });
});

describe("systems/interface.ts: Inspect", () => {
  it("?exhibit starts in Inspect at the middle of the plinth's clear arc, looking at it", async () => {
    const ctx = await boot("?exhibit=E07");
    frames(ctx, 0.2);
    const focus = exhibitFocus("E07")!;
    const want = cameraPosition(focus, focus.start);
    expect(ctx.camera.position.distanceTo({ x: want.x, y: want.y, z: want.z } as never)).toBeLessThan(1e-6);
    const look = ctx.camera.getWorldDirection(ctx.camera.position.clone());
    const toTarget = { x: focus.target.x - want.x, y: focus.target.y - want.y, z: focus.target.z - want.z };
    const len = Math.hypot(toTarget.x, toTarget.y, toTarget.z);
    expect(look.x * (toTarget.x / len) + look.y * (toTarget.y / len) + look.z * (toTarget.z / len)).toBeGreaterThan(0.9999);
    // The control bar is up, and the exhibit has no stage card.
    const layer = ctx.ui.layer("inspect").element;
    expect((layer.querySelector(".mm-inspect-bar") as HTMLElement).hidden).toBe(false);
    expect((layer.querySelector(".mm-inspect-card") as HTMLElement).hidden).toBe(true);
  });

  it("orbits by dragging and by the buttons, and never leaves the arc", async () => {
    const ctx = await boot("?exhibit=E07");
    frames(ctx, 0.2);
    const canvas = ctx.view.renderer.domElement;
    const plinth = PLINTHS[6]!;
    const raw = (): number => Math.atan2(ctx.camera.position.z - plinth.z, ctx.camera.position.x - plinth.x);
    const centre = raw();
    const azimuth = (): number => Math.atan2(Math.sin(raw() - centre), Math.cos(raw() - centre)) + centre;
    const start = centre;
    canvas.dispatchEvent(new MouseEvent("pointerdown", { button: 0, clientX: 400, clientY: 300 }));
    canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 420, clientY: 300 }));
    canvas.dispatchEvent(new MouseEvent("pointerup", { button: 0, clientX: 420, clientY: 300 }));
    frames(ctx, 1);
    const moved = azimuth() - start;
    expect(moved).toBeCloseTo(20 * 0.006, 2);
    // A huge drag is held at the end of the arc.
    canvas.dispatchEvent(new MouseEvent("pointerdown", { button: 0, clientX: 0, clientY: 300 }));
    canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 5000, clientY: 300 }));
    canvas.dispatchEvent(new MouseEvent("pointerup", { button: 0, clientX: 5000, clientY: 300 }));
    frames(ctx, 2);
    const half = (plinth.view.spanDeg / 2) * (Math.PI / 180);
    expect(Math.abs(azimuth() - start)).toBeLessThanOrEqual(half + 1e-6);
    // Buttons do the same, from the keyboard.
    const left = ctx.ui.layer("inspect").element.querySelector('button[data-key="inspect.left"]') as HTMLButtonElement;
    for (let i = 0; i < 100; i++) left.click();
    frames(ctx, 2);
    expect(Math.abs(azimuth() - start)).toBeLessThanOrEqual(half + 1e-6);
    // The wheel zooms within the distance range.
    const wheel = new Event("wheel", { cancelable: true }) as WheelEvent;
    Object.defineProperty(wheel, "deltaY", { value: -100000 });
    canvas.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    frames(ctx, 2);
    const distance = Math.hypot(ctx.camera.position.x - plinth.x, ctx.camera.position.z - plinth.z);
    expect(distance).toBeCloseTo(plinth.view.radiusMin, 3);
  });

  it("leaves Inspect with Escape and with the Leave button, and lands the visitor where the camera was", async () => {
    const ctx = await boot("?exhibit=E07");
    frames(ctx, 0.2);
    const at = ctx.camera.position.clone();
    ctx.shortcuts.dispatch({ key: "Escape" }, "down");
    expect(ctx.mode.state.name).toBe("free");
    frames(ctx, 1);
    expect(ctx.camera.position.x).toBeCloseTo(at.x, 3);
    expect(ctx.camera.position.y).toBeCloseTo(1.7, 3);
    ctx.mode.inspect("E08");
    frames(ctx, 0.2);
    (ctx.ui.layer("inspect").element.querySelector('button[data-key="inspect.leave"]') as HTMLButtonElement).click();
    expect(ctx.mode.state.name).toBe("free");
    frames(ctx, 0.2);
    expect((ctx.ui.layer("inspect").element.querySelector(".mm-inspect-bar") as HTMLElement).hidden).toBe(true);
  });

  it("moves to another exhibit or stage when goTo changes the target", async () => {
    const ctx = await boot("?exhibit=E07");
    frames(ctx, 0.2);
    ctx.mode.inspect("E26");
    frames(ctx, 0.2);
    const p = PLINTHS[25]!;
    expect(Math.hypot(ctx.camera.position.x - p.x, ctx.camera.position.z - p.z)).toBeLessThan(p.view.radiusMax + 1e-6);
  });

  it("?stage inspects a stage: a card with its name, passes and status, the camera outside the machine", async () => {
    const ctx = await boot("?stage=M12");
    frames(ctx, 0.2);
    const card = ctx.ui.layer("inspect").element.querySelector(".mm-inspect-card") as HTMLElement;
    expect(card.hidden).toBe(false);
    expect(card.textContent).toContain("M12");
    expect(card.textContent).toContain("Trampolines");
    expect(card.textContent).toContain("Marbles passed: 0");
    expect(card.textContent).toContain("Not operating");
    expect(Math.hypot(ctx.camera.position.x, ctx.camera.position.z)).toBeGreaterThan(5);
    ctx.registry.register({ id: "M12", step: () => undefined, passCount: () => 7 });
    frames(ctx, 0.3);
    expect(card.textContent).toContain("Marbles passed: 7");
    expect(card.textContent).toContain("Running");
    ctx.strings.setLang("es");
    expect(card.textContent).toContain("En marcha");
  });

  it("hides every interface layer with ?record=1 during a tour", async () => {
    const ctx = await boot("?tour=1&record=1");
    frames(ctx, 0.2);
    for (const name of ["minimap", "directory", "inspect"]) expect(ctx.ui.layer(name).visible).toBe(false);
    expect(ctx.visitor.pose.x).toBeCloseTo(VISITOR_START.x, 6);
  });
});
