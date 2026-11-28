// @vitest-environment happy-dom
import { SpotLight, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { EXHIBITS, STAGES } from "../catalog";
import { VISITOR_START } from "../layout";
import { collectSystems } from "./boot";
import { installHook } from "./hook";
import { LIGHT_BUDGET } from "./lights";
import { createRuntime } from "./runtime";
import type { Runtime } from "./runtime";
import { QUALITY_SETTINGS } from "./quality";

const stringModules = import.meta.glob("../strings/*.ts", { eager: true });

function make(search = ""): Runtime {
  return createRuntime({ search, stringModules, uiRoot: document.createElement("div") });
}

describe("window.__museum", () => {
  it("has the documented shape with 40 exhibits and 30 stages, all unbuilt at first", () => {
    const rt = make();
    const hook = installHook(window, rt);
    expect(window.__museum).toBe(hook);
    expect(hook.ready).toBe(false);
    expect(hook.exhibits).toHaveLength(40);
    expect(hook.exhibits.map((e) => e.id)).toEqual(EXHIBITS.map((e) => e.id));
    for (const e of hook.exhibits) {
      expect(e.running).toBe(false);
      expect(e.metrics).toEqual({});
      expect(e.name.length).toBeGreaterThan(0);
    }
    expect(hook.marble.stages).toHaveLength(30);
    expect(hook.marble.stages.map((s) => s.id)).toEqual(STAGES.map((s) => s.id));
    expect(hook.marble.stages.every((s) => s.passCount === 0 && s.name.length > 0)).toBe(true);
    expect(hook.marble.marbles).toEqual([]);
    expect(hook.marble.lostCount).toBe(0);
    expect(hook.tour).toMatchObject({ status: "idle", currentStop: null });
    expect(hook.tour.log).toEqual([]);
    expect(typeof hook.goTo).toBe("function");
    expect(typeof hook.setTimeScale).toBe("function");
    expect(typeof hook.resetAll).toBe("function");
  });

  it("reads live exhibit state, metrics and pass counts", () => {
    const rt = make();
    const hook = installHook(window, rt);
    let angle = 0;
    rt.registry.register({ id: "E01", step: () => angle++, metrics: () => ({ angle }) });
    let passes = 0;
    rt.registry.register({ id: "M04", step: () => passes++, passCount: () => passes });
    rt.sim.stepN(10);
    expect(hook.exhibits[0]).toMatchObject({ id: "E01", running: true, metrics: { angle: 10 } });
    expect(hook.exhibits[1]?.running).toBe(false);
    expect(hook.marble.stages[3]?.passCount).toBe(10);
    rt.registry.setPaused("E01", true);
    expect(hook.exhibits[0]?.running).toBe(false);
  });

  it("goTo inspects an E or M id, starts the tour at a T id, and refuses anything else", () => {
    const rt = make();
    const hook = installHook(window, rt);
    expect(hook.goTo("E07")).toBe(true);
    expect(rt.mode.state).toEqual({ name: "inspect", target: "E07" });
    expect(hook.goTo("M12")).toBe(true);
    expect(rt.mode.state.target).toBe("M12");

    expect(hook.goTo("T05")).toBe(false);
    const started: number[] = [];
    rt.tour.attach({ startAt: (n) => started.push(n) });
    expect(hook.goTo("T05")).toBe(true);
    expect(hook.goTo("T73")).toBe(true);
    expect(hook.goTo("T74")).toBe(false);
    expect(hook.goTo("E41")).toBe(false);
    expect(hook.goTo("nonsense")).toBe(false);
    expect(started).toEqual([5, 73]);
  });

  it("setTimeScale and resetAll act on the simulation and the visitor", () => {
    const rt = make();
    const hook = installHook(window, rt);
    hook.setTimeScale(10);
    expect(rt.sim.timeScale).toBe(4);
    rt.camera.position.set(50, 3, 50);
    rt.sim.stepN(5);
    hook.resetAll();
    expect(rt.sim.stepCount).toBe(0);
    expect(rt.camera.position.toArray()).toEqual([VISITOR_START.x, VISITOR_START.y, VISITOR_START.z]);
  });

  it("reports the marble machine and tour once they attach", () => {
    const rt = make();
    const hook = installHook(window, rt);
    rt.marble.attach({ marbles: () => [{ id: 1, position: { x: 1, y: 2, z: 3 }, stage: "M05" }], lostCount: () => 2 });
    rt.tour.status = "running";
    rt.tour.currentStop = 3;
    rt.tour.log.push({ stop: 2, id: "T02", subject: "E02", start: 1, end: 9, operating: true });
    expect(hook.marble.marbles).toEqual([{ id: 1, position: { x: 1, y: 2, z: 3 }, stage: "M05" }]);
    expect(hook.marble.lostCount).toBe(2);
    expect(hook.tour.status).toBe("running");
    expect(hook.tour.currentStop).toBe(3);
    expect(hook.tour.log).toHaveLength(1);
    expect(() => rt.marble.attach({ marbles: () => [], lostCount: () => 0 })).toThrow();
  });
});

describe("runtime", () => {
  it("starts from the URL: mode, seed, quality and record", () => {
    const rt = make("?exhibit=E07&seed=42&quality=low&record=1");
    expect(rt.mode.state).toEqual({ name: "inspect", target: "E07" });
    expect(rt.rng.seed).toBe(42);
    expect(rt.quality.level).toBe("low");
    expect(rt.quality.settings).toBe(QUALITY_SETTINGS.low);
    expect(rt.ui.layer("hud").visible).toBe(false);
    expect(rt.ui.layer("captions").visible).toBe(true);
  });

  it("starts the camera in the lobby with a 60 degree vertical field of view", () => {
    const rt = make();
    expect(rt.camera.fov).toBe(60);
    expect(rt.camera.position.y).toBe(VISITOR_START.y);
  });

  it("follows the language with the units locale", () => {
    const rt = make();
    rt.strings.setLang("es");
    expect(rt.units.format(1.5, "speed")).toBe("1,5 m/s");
  });

  it("reports loading progress", () => {
    const rt = make();
    expect(rt.loading.progress).toBe(1);
    const a = rt.loading.begin("a");
    const b = rt.loading.begin("b");
    a();
    a();
    expect(rt.loading.progress).toBe(0.5);
    b();
    expect(rt.loading.progress).toBe(1);
  });

  it("resets the random streams with everything else", () => {
    const rt = make("?seed=9");
    const s = rt.rng.stream("tour");
    const first = [s.next(), s.next()];
    rt.resetAll();
    expect([s.next(), s.next()]).toEqual(first);
  });
});

describe("light budget (R16)", () => {
  const spots = (rt: Runtime): SpotLight[] => rt.scene.children.filter((c): c is SpotLight => c instanceof SpotLight);

  it("owns a fixed number of spotlights, with at most N casting shadows", () => {
    const rt = make("?quality=high");
    expect(spots(rt)).toHaveLength(LIGHT_BUDGET.spots);
    expect(spots(rt).filter((s) => s.castShadow)).toHaveLength(LIGHT_BUDGET.shadowSpots);
    expect(spots(rt)[0]?.shadow.mapSize.x).toBe(2048);
  });

  it("casts no shadows at low quality", () => {
    expect(spots(make("?quality=low")).some((s) => s.castShadow)).toBe(false);
  });

  it("reassigns the same lights to the nearest plinths without adding or removing any", () => {
    const rt = make();
    const before = rt.scene.children.length;
    const casting = spots(rt).map((s) => s.castShadow);

    rt.lights.update(new Vector3(30, 1.7, 20));
    const first = [...rt.lights.assigned];
    rt.lights.update(new Vector3(-40, 1.7, -10));
    const second = [...rt.lights.assigned];

    expect(first).toHaveLength(LIGHT_BUDGET.spots);
    expect(second).toHaveLength(LIGHT_BUDGET.spots);
    expect(second).not.toEqual(first);
    expect(rt.scene.children).toHaveLength(before);
    expect(spots(rt).map((s) => s.castShadow)).toEqual(casting);
    expect(spots(rt).every((s) => s.intensity > 0)).toBe(true);
  });
});

describe("collectSystems", () => {
  it("orders systems by order, then name, and rejects modules without a system", () => {
    const sys = (name: string, order?: number): { system: unknown } => ({ system: { name, order, init: () => undefined } });
    const found = collectSystems({ "./systems/b.ts": sys("b"), "./systems/a.ts": sys("a"), "./systems/c.ts": sys("c", -1) });
    expect(found.map((s) => s.name)).toEqual(["c", "a", "b"]);
    expect(() => collectSystems({ "./systems/x.ts": {} })).toThrow(/system/);
    expect(collectSystems({})).toEqual([]);
  });
});
