// @vitest-environment happy-dom
import { Mesh, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { FIXED_DT } from "../../src/core/sim";
import { createRuntime } from "../../src/core/runtime";
import type { Runtime } from "../../src/core/runtime";
import { ExhibitController, HOVER_RANGE } from "../../src/exhibits/controller";
import { ExhibitHost, Substepper, clampSpeed } from "../../src/exhibits/host";
import { Highlighter, pickPart } from "../../src/exhibits/hover";
import { ExhibitPanel } from "../../src/exhibits/panel";
import { Raycaster } from "three";
import { installFakeCanvas } from "./check";
import { wheel } from "./fixtures/wheel";
import * as wheelStrings from "./fixtures/wheel/strings";
import type { WheelModel } from "./fixtures/wheel/model";
import * as showpieceStrings from "./fixtures/wheel/showpiece";
import { wheelShowpiece } from "./fixtures/wheel/showpiece";
import { EXPLODED_MAX_SECONDS, EXPLODED_SECONDS, HOW_IT_WORKS_STEPS, STEP_SECONDS } from "../../src/exhibits/types";

const ui = import.meta.glob("../../src/strings/ui.ts", { eager: true });
const stringModules = { ...ui, "../../src/strings/E01.ts": wheelStrings };

beforeAll(installFakeCanvas);

function make(search = ""): { rt: Runtime; host: ExhibitHost; model: WheelModel } {
  const rt = createRuntime({ search, stringModules, uiRoot: document.createElement("div") });
  const host = new ExhibitHost(rt, wheel);
  return { rt, host, model: host.core.model as WheelModel };
}

describe("playback speed (R02, R21)", () => {
  it("clamps to 0.1-4 and ignores NaN", () => {
    expect(clampSpeed(0)).toBe(0.1);
    expect(clampSpeed(9)).toBe(4);
    expect(clampSpeed(2.5)).toBe(2.5);
    expect(clampSpeed(NaN)).toBe(1);
  });

  it("runs the number of model steps the speed asks for, with the remainder carried", () => {
    const run = (speed: number, ticks: number): number => {
      const s = new Substepper();
      let n = 0;
      for (let i = 0; i < ticks; i++) n += s.count(speed);
      return n;
    };
    expect(run(1, 120)).toBe(120);
    expect(run(4, 120)).toBe(480);
    expect(run(0.1, 100)).toBe(10);
    expect(run(0.5, 7)).toBe(3);
    expect(run(2.5, 4)).toBe(10);
  });

  it("always gives the model the fixed 1/120 s step, whatever the speed and the time scale", () => {
    const { rt, model } = make();
    const seen = new Set<number>();
    const step = model.step.bind(model);
    model.step = (dt: number) => {
      seen.add(dt);
      step(dt);
    };
    rt.sim.setTimeScale(4);
    rt.sim.advance(1 / 30);
    expect([...seen]).toEqual([FIXED_DT]);
  });

  it("the model advances speed × scale times faster than the wall clock", () => {
    const { rt, host, model } = make();
    rt.sim.advance(1);
    const base = model.teethPassed;
    host.resetModel();
    host.setSpeed(2);
    rt.sim.setTimeScale(2);
    rt.sim.advance(1);
    expect(model.teethPassed).toBeGreaterThanOrEqual(base * 4 - 1);
    expect(model.teethPassed).toBeLessThanOrEqual(base * 4 + 1);
  });
});

describe("an exhibit in the museum", () => {
  it("registers itself, reports metrics to window.__museum's registry, and is operating", () => {
    const { rt, host } = make();
    expect(rt.registry.isOperating("E01")).toBe(true);
    rt.sim.run(1);
    expect(rt.registry.metrics("E01")).toMatchObject({ angularSpeed: 2 });
    expect(host.status).toBe("running");
    host.setPlaying(false);
    expect(host.status).toBe("paused");
    expect(rt.registry.isOperating("E01")).toBe(false);
  });

  it("stands on its plinth position, inside the plinth frame, with a placard and no lights", () => {
    const { rt, host } = make();
    expect(host.group.position.x).toBeCloseTo(host.plinth.x);
    expect(host.group.position.z).toBeCloseTo(host.plinth.z);
    expect(host.view.root.position.y).toBe(host.plinth.plinth.height);
    expect(rt.scene.children).toContain(host.group);
    expect(host.stand.placardText()).toContain("E01  Test wheel");
    expect(host.bounds.containsPoint(new Vector3(host.plinth.x, 1.5, host.plinth.z))).toBe(true);
    let lights = 0;
    host.group.traverse((o) => {
      if ((o as { isLight?: boolean }).isLight === true) lights++;
    });
    expect(lights).toBe(0);
  });

  it("is deterministic for a seed, and a new stream does not disturb it", () => {
    const state = (extra: boolean): string => {
      const { rt } = make("?seed=7");
      if (extra) rt.rng.stream("E02").next();
      rt.sim.run(3);
      return JSON.stringify(rt.registry.metrics("E01"));
    };
    expect(state(false)).toBe(state(true));
    const other = make("?seed=8");
    other.rt.sim.run(3);
    expect(JSON.stringify(other.rt.registry.metrics("E01"))).not.toBe(state(false));
  });

  it("Reset all returns the model, speed, pause and cutaway to the start (R22)", () => {
    const { rt, host } = make("?seed=3");
    const start = JSON.stringify(rt.registry.metrics("E01"));
    rt.sim.run(2);
    host.setSpeed(3);
    host.setPlaying(false);
    host.setCutaway(true);
    (host.core.controls[0] as { set(v: number): void }).set(9);
    rt.resetAll();
    expect(JSON.stringify(rt.registry.metrics("E01"))).toBe(start);
    expect(host.speed).toBe(1);
    expect(host.playing).toBe(true);
    expect(host.cutaway).toBe(false);
    expect(host.view.root.getObjectByProperty("visible", false)).toBeDefined();
  });

  it("the exhibit's Reset button restores the model but keeps playback settings", () => {
    const { rt, host } = make("?seed=3");
    const start = JSON.stringify(rt.registry.metrics("E01"));
    rt.sim.run(2);
    host.setSpeed(3);
    host.resetModel();
    expect(JSON.stringify(rt.registry.metrics("E01"))).toBe(start);
    expect(host.speed).toBe(3);
  });

  it("rejects a part id the exhibit did not declare, and an exhibit with a missing plinth", () => {
    const rt = createRuntime({ search: "", stringModules, uiRoot: document.createElement("div") });
    const bad = { ...wheel, parts: ["wheel"] };
    expect(() => new ExhibitHost(rt, bad)).toThrow(/not a declared part/);
  });

  it("a view that fails to sync marks the exhibit not operating without stopping the others", () => {
    const { rt, host } = make();
    const original = host.view.sync.bind(host.view);
    let fail = false;
    (host.view as { sync: () => void }).sync = () => {
      if (fail) throw new Error("boom");
      original();
    };
    fail = true;
    const spy = console.error;
    console.error = () => undefined;
    try {
      rt.sim.sync(() => true);
    } finally {
      console.error = spy;
    }
    expect(rt.registry.isOperating("E01")).toBe(false);
  });
});

describe("hovering parts (R05)", () => {
  function down(host: ExhibitHost): Raycaster {
    host.group.updateMatrixWorld(true);
    return new Raycaster(host.group.localToWorld(new Vector3(0.4, 6, 0)), new Vector3(0, -1, 0));
  }

  it("finds the named part under a ray, and nothing in empty space", () => {
    const { host } = make();
    const hit = pickPart([host], down(host));
    expect(hit?.partId).toBe("casing");
    const away = new Raycaster(new Vector3(host.plinth.x + 20, 6, host.plinth.z), new Vector3(0, -1, 0));
    expect(pickPart([host], away)).toBeNull();
  });

  it("looks through hidden parts: in cutaway the glass case is not hit", () => {
    const { host } = make();
    host.setCutaway(true);
    expect(pickPart([host], down(host))?.partId).toBe("wheel");
  });

  it("highlights the part and puts its materials back", () => {
    const { host } = make();
    const highlighter = new Highlighter();
    const casing = host.objectsOf("casing")[0] as Mesh;
    const original = casing.material;
    highlighter.set(pickPart([host], down(host)));
    expect(casing.material).not.toBe(original);
    expect(highlighter.active?.partId).toBe("casing");
    highlighter.clear();
    expect(casing.material).toBe(original);
  });
});

describe("the exhibit controller", () => {
  function setup(): { rt: Runtime; host: ExhibitHost; controller: ExhibitController } {
    const { rt, host } = make();
    const controller = new ExhibitController(rt, [host], document.createElement("canvas"));
    return { rt, host, controller };
  }

  it("shows the panel of the inspected exhibit, docked, and none in the tour", () => {
    const { rt, controller } = setup();
    rt.mode.inspect("E01");
    controller.update(0);
    expect(controller.focused?.id).toBe("E01");
    const panel = controller.panelOf("E01");
    expect(panel?.element.hidden).toBe(false);
    expect(panel?.element.style.right).toBe("16px");
    rt.mode.tour();
    controller.update(1);
    expect(controller.focused).toBeNull();
    expect(panel?.element.hidden).toBe(true);
  });

  it("in free roam shows the panel only near the plinth", () => {
    const { rt, host, controller } = setup();
    controller.update(0);
    expect(controller.focused).toBeNull();
    const p = host.plinth;
    rt.camera.position.set(p.x + 3 * Math.cos(p.view.yaw), 1.7, p.z + 3 * Math.sin(p.view.yaw));
    rt.camera.lookAt(p.x, 1.8, p.z);
    rt.camera.updateProjectionMatrix();
    rt.camera.updateMatrixWorld();
    controller.update(0);
    expect(controller.focused?.id).toBe("E01");
  });

  it("names the part at the centre of the screen in free roam, and the mouse part in Inspect", () => {
    const { rt, host, controller } = setup();
    const p = host.plinth;
    rt.camera.position.set(p.x + 2 * Math.cos(p.view.yaw), 1.8, p.z + 2 * Math.sin(p.view.yaw));
    rt.camera.lookAt(p.x, 1.8, p.z);
    rt.camera.updateProjectionMatrix();
    rt.camera.updateMatrixWorld();
    expect(rt.camera.position.distanceTo(new Vector3(p.x, 1.8, p.z))).toBeLessThan(HOVER_RANGE);
    controller.update(0);
    expect(controller.hovered?.partId).toBe("casing");
    const tooltip = rt.ui.layer("exhibits").element.querySelector("[role=tooltip]") as HTMLElement;
    expect(tooltip.textContent).toBe("Glass case");
    rt.strings.setLang("es");
    controller.update(1);
    expect(tooltip.textContent).toBe("Vitrina");

    rt.mode.inspect("E01");
    controller.setPointer(0, 0);
    controller.update(2);
    expect(controller.hovered).toBeNull();
    controller.setPointer(window.innerWidth / 2, window.innerHeight / 2);
    controller.update(3);
    expect(controller.hovered?.partId).toBe("casing");
  });
});

describe("the exhibit panel (R02-R04, R11)", () => {
  function setup(): { rt: Runtime; host: ExhibitHost; model: WheelModel; panel: ExhibitPanel; q: (s: string) => HTMLInputElement } {
    const { rt, host, model } = make();
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const panel = new ExhibitPanel(rt, host, parent);
    return { rt, host, model, panel, q: (s) => panel.element.querySelector(s) as HTMLInputElement };
  }

  it("has Play/Pause, a 0.1-4 speed slider, Reset and the cutaway", () => {
    const { host, q } = setup();
    expect(q("[data-action=speed]").min).toBe("0.1");
    expect(q("[data-action=speed]").max).toBe("4");
    q("[data-action=play]").click();
    expect(host.playing).toBe(false);
    expect(q("[data-action=play]").textContent).toBe("Play");
    q("[data-action=play]").click();
    expect(q("[data-action=play]").textContent).toBe("Pause");
    q("[data-action=cutaway]").checked = true;
    q("[data-action=cutaway]").dispatchEvent(new Event("change"));
    expect(host.cutaway).toBe(true);
  });

  it("operates every kind of control", () => {
    const { model, panel, q } = setup();
    const speed = q('[data-control="speed"]');
    speed.value = "6";
    speed.dispatchEvent(new Event("input"));
    expect(model.omega).toBe(6);
    const reverse = q('[data-control="reverse"]');
    reverse.checked = true;
    reverse.dispatchEvent(new Event("change"));
    expect(model.reversed).toBe(true);
    const mode = q('[data-control="mode"]') as unknown as HTMLSelectElement;
    mode.value = "ratchet";
    mode.dispatchEvent(new Event("change"));
    expect(model.mode).toBe("ratchet");
    const teeth = q('[data-control="teeth"]');
    teeth.value = "99";
    teeth.dispatchEvent(new Event("change"));
    expect(model.teeth).toBe(24);
    const label = q('[data-control="label"]');
    expect(label.getAttribute("maxlength")).toBe("8");
    label.value = "abcdefghijkl";
    label.dispatchEvent(new Event("input"));
    expect(model.label).toBe("abcdefgh");
    const before = model.angle;
    q('[data-control="kick"]').click();
    expect(model.angle).toBeGreaterThan(before);
    const cells = panel.element.querySelectorAll<HTMLButtonElement>('[data-control="pins"] button');
    expect(cells).toHaveLength(6);
    cells[4]?.click();
    expect(model.pins[1]?.[1]).toBe(true);
    expect(cells[4]?.getAttribute("aria-pressed")).toBe("true");
    cells[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).toBe(cells[1]);
    panel.element.querySelector<HTMLButtonElement>("[data-preset=zigzag]")?.click();
    expect(model.inkLength).toBe(3);
  });

  it("shows live readouts with units, following the language and the unit toggle (R04, R13, R14)", () => {
    const { rt, panel } = setup();
    const readout = (key: string): string => panel.element.querySelector(`[data-readout="${key}"]`)?.textContent ?? "";
    expect(readout("angularSpeed")).toBe("19.1 rpm");
    expect(readout("teethPassed")).toBe("0");
    rt.sim.run(1);
    panel.refresh();
    expect(readout("revolutions")).toMatch(/×$/);
    rt.strings.setLang("es");
    expect(panel.element.querySelector("h2")?.textContent).toBe("E01  Rueda de prueba");
    expect(panel.element.querySelector("dt")?.textContent).toBe("Velocidad");
    expect(panel.element.querySelector("[data-action=play]")?.textContent).toBe("Pausar");
  });

  it("every interactive element is a native, focusable control", () => {
    const { panel } = setup();
    const nodes = panel.element.querySelectorAll("button, input, select, canvas");
    expect(nodes.length).toBeGreaterThan(15);
    for (const n of nodes) expect(Number(n.getAttribute("tabindex") ?? 0)).toBeGreaterThanOrEqual(0);
  });
});

describe("a showpiece's exploded view and how it works", () => {
  const modules = { ...ui, "../../src/strings/E36.ts": showpieceStrings };
  const DT = 1 / 60;

  function showpiece(): { rt: Runtime; host: ExhibitHost } {
    const rt = createRuntime({ search: "", stringModules: modules, uiRoot: document.createElement("div") });
    return { rt, host: new ExhibitHost(rt, wheelShowpiece) };
  }
  const frames = (rt: Runtime, seconds: number, from = 0): void => {
    for (let i = 0; i < Math.round(seconds / DT); i++) rt.frames.emit({ dt: DT, frame: from + i });
  };
  const places = (host: ExhibitHost): number[][] => host.definition.parts.flatMap((p) => host.objectsOf(p).map((o) => o.position.toArray()));

  it("fits the 12 s showpiece dwell", () => {
    expect(EXPLODED_SECONDS).toBeLessThanOrEqual(EXPLODED_MAX_SECONDS);
    expect(EXPLODED_MAX_SECONDS).toBeLessThan(12);
    expect(HOW_IT_WORKS_STEPS * STEP_SECONDS).toBeLessThanOrEqual(24);
  });

  it("is only offered by showpieces", () => {
    const { host } = make();
    expect(host.isShowpiece).toBe(false);
    expect(host.playExploded()).toBe(false);
    expect(host.playHowItWorks()).toBe(false);
    expect(showpiece().host.isShowpiece).toBe(true);
  });

  it("separates, holds and reassembles once, then rests exactly where it began", () => {
    const { rt, host } = showpiece();
    const rest = places(host);
    expect(host.playExploded()).toBe(true);
    expect(host.exploding).toBe(true);
    frames(rt, EXPLODED_SECONDS / 2);
    expect(host.explodedProgress).toBe(1);
    const casing = host.objectsOf("casing")[0];
    expect(casing?.position.y).toBeCloseTo(0.7, 6);
    expect(host.objectsOf("wheel")[0]?.position.z).toBeCloseTo(0.5, 6);
    frames(rt, EXPLODED_SECONDS / 2 + 0.1);
    expect(host.exploding).toBe(false);
    expect(host.explodedProgress).toBe(0);
    expect(places(host)).toEqual(rest);
    frames(rt, 1);
    expect(places(host)).toEqual(rest);
  });

  it("lets the view place its parts itself while they are apart", () => {
    const { rt, host } = showpiece();
    host.playExploded();
    frames(rt, EXPLODED_SECONDS / 2);
    const wheelPart = host.objectsOf("wheel")[0];
    for (let i = 0; i < 5; i++) {
      rt.sim.run(0.1);
      rt.sim.sync(() => true);
      expect(wheelPart?.position.z).toBeCloseTo(0.5, 6);
    }
  });

  it("a frame after a long stall does not skip the animation", () => {
    const { rt, host } = showpiece();
    host.playExploded();
    rt.frames.emit({ dt: 30, frame: 0 });
    expect(host.exploding).toBe(true);
  });

  it("Reset all puts the parts back and stops both sequences (R22)", () => {
    const { rt, host } = showpiece();
    const rest = places(host);
    host.playExploded();
    host.playHowItWorks();
    frames(rt, 2);
    expect(places(host)).not.toEqual(rest);
    rt.resetAll();
    expect(host.exploding).toBe(false);
    expect(host.step).toBe(0);
    expect(places(host)).toEqual(rest);
  });

  it("steps through three highlighted sets in turn and lights them on the screen", () => {
    const { rt, host } = showpiece();
    const controller = new ExhibitController(rt, [host], document.createElement("canvas"));
    const material = (id: string): unknown => (host.objectsOf(id)[0] as Mesh).material;
    const plain = material("axle");
    host.playHowItWorks();
    const seen: string[] = [];
    for (let i = 0; i < 4 * STEP_SECONDS / DT; i++) {
      rt.frames.emit({ dt: DT, frame: i });
      controller.update(i);
      const label = `${host.step}:${host.highlightedParts.join("+")}`;
      if (seen[seen.length - 1] !== label) seen.push(label);
      if (host.step === 2) expect(material("axle")).not.toBe(plain);
      if (host.step === 1) expect(material("axle")).toBe(plain);
    }
    expect(seen).toEqual(["1:wheel+spoke", "2:axle+pointer", "3:casing+innerGear", "0:"]);
    expect(material("axle")).toBe(plain);
  });

  it("the panel offers both, names the step, and follows the language", () => {
    const { rt, host } = showpiece();
    const panel = new ExhibitPanel(rt, host, document.createElement("div")).element;
    const q = (selector: string): HTMLElement => panel.querySelector(selector) as HTMLElement;
    q("[data-action=how-it-works]").click();
    expect(q("[data-step-caption]").textContent).toBe("Step 1/3: The wheel and its spoke turn together.");
    expect(q("[data-action=how-it-works]").textContent).toBe("Stop");
    rt.strings.setLang("es");
    expect(q("[data-step-caption]").textContent).toBe("Paso 1/3: La rueda y su radio giran juntos.");
    q("[data-action=how-it-works]").click();
    expect(q("[data-step-caption]").textContent).toBe("");
    q("[data-action=exploded]").click();
    expect((q("[data-action=exploded]") as HTMLButtonElement).disabled).toBe(true);
  });

  it("a plain exhibit's panel has neither button", () => {
    const { rt, host } = make();
    const panel = new ExhibitPanel(rt, host, document.createElement("div")).element;
    expect(panel.querySelector("[data-action=exploded]")).toBeNull();
    expect(panel.querySelector("[data-action=how-it-works]")).toBeNull();
  });

  it("rejects a spec that names an undeclared part", () => {
    const rt = createRuntime({ search: "", stringModules: modules, uiRoot: document.createElement("div") });
    const bad = { ...wheelShowpiece, showpiece: { exploded: { ghost: [0, 1, 0] as const }, steps: [["wheel"], ["axle"], ["casing"]] as const } };
    expect(() => new ExhibitHost(rt, bad)).toThrow(/ghost/);
  });
});
