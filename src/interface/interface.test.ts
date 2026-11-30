// @vitest-environment happy-dom
import { Sphere, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXHIBITS, STAGES } from "../catalog";
import { createRuntime } from "../core/runtime";
import type { Runtime } from "../core/runtime";
import { CAMERA, HALLS, HALL_HEIGHT, MACHINE, MEZZANINE, PLINTHS, distanceToRect, footprint, hallToWorld, insideHall } from "../layout";
import { cameraPosition, clampOrbit, exhibitFocus, stageFocus } from "./focus";
import { ITEM_IDS, itemRow, itemRows } from "./items";
import { stageStation, stationOf } from "./stations";

const stringModules = import.meta.glob("../strings/*.ts", { eager: true });

function runtime(modules = stringModules): Runtime {
  return createRuntime({ search: "", stringModules: modules, uiRoot: document.createElement("div") });
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => new Proxy({}, { get: () => () => ({ width: 10 }) })) as never);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("itemRows: the registry-driven listing", () => {
  it("lists all 70 items in catalog order, every one not operating before anything is built", () => {
    const rt = runtime();
    const rows = itemRows(rt);
    expect(rows).toHaveLength(70);
    expect(rows.map((r) => r.id)).toEqual(ITEM_IDS);
    expect(rows.filter((r) => r.kind === "exhibit")).toHaveLength(EXHIBITS.length);
    expect(rows.filter((r) => r.kind === "stage")).toHaveLength(STAGES.length);
    expect(rows.every((r) => r.status === "notOperating")).toBe(true);
  });

  it("uses the catalog name and no summary when a stage has no strings", () => {
    const bare = STAGES[0]!;
    const modules = Object.fromEntries(
      Object.entries(stringModules).filter(([path]) => path !== `../strings/${bare.id}.ts`),
    );
    const rt = runtime(modules);
    expect(rt.strings.ids()).not.toContain(bare.id);
    expect(itemRow(rt, bare.id)).toMatchObject({ name: bare.name, summary: null });
  });

  it("shows an item as running when it is registered, paused when paused, not operating when it throws", () => {
    const rt = runtime();
    let boom = false;
    rt.registry.register({
      id: "E01",
      step: () => {
        if (boom) throw new Error("jam");
      },
    });
    expect(itemRow(rt, "E01").status).toBe("running");
    expect(itemRow(rt, "E02").status).toBe("notOperating");
    rt.registry.setPaused("E01", true);
    expect(itemRow(rt, "E01").status).toBe("paused");
    rt.registry.setPaused("E01", false);
    boom = true;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    rt.sim.stepN(1);
    expect(itemRow(rt, "E01").status).toBe("notOperating");
  });

  it("takes the summary from the item's strings file, in the current language", () => {
    const rt = runtime();
    const en = itemRow(rt, "E01").summary;
    expect(en).toMatch(/pendulum/i);
    rt.strings.setLang("es");
    expect(itemRow(rt, "E01").summary).toMatch(/péndulo/i);
    expect(itemRow(rt, "E01").summary).not.toBe(en);
  });
});

describe("stations: where a visitor stands for each item", () => {
  it("gives every one of the 70 items a station, and the 30 stage stations are well apart", () => {
    for (const id of ITEM_IDS) expect(stationOf(id), id).toBeDefined();
    expect(stationOf("T01")).toBeUndefined();
    const stations = STAGES.map((s) => stageStation(s.id) as { x: number; z: number });
    for (const [i, a] of stations.entries()) {
      const radius = Math.hypot(a.x - MACHINE.x, a.z - MACHINE.z);
      expect(radius).toBeGreaterThan(MACHINE.radius + 2);
      expect(radius).toBeLessThan(MEZZANINE.railingRadius - 1);
      for (const b of stations.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(3);
    }
  });

  it("walks the visitor from the lobby to every exhibit and stage station through walkTo", () => {
    const rt = runtime();
    for (const id of ITEM_IDS) {
      rt.resetAll();
      const station = stationOf(id) as { x: number; z: number };
      const ok = id.startsWith("E") ? rt.visitor.walkToExhibit(id) : rt.visitor.walkTo(station);
      expect(ok, `${id} has a route`).toBe(true);
      for (let t = 0; t < 60 && rt.visitor.walking; t += 1 / 60) rt.visitor.update(1 / 60);
      expect(rt.visitor.walking, `${id} arrives within 60 s`).toBe(false);
      expect(Math.hypot(rt.visitor.pose.x - station.x, rt.visitor.pose.z - station.z), `${id} arrives at its station`).toBeLessThan(0.6);
    }
  });
});

describe("Inspect focus: where the camera can be", () => {
  const states = [-1, 0, 1].flatMap((yaw) =>
    [0, 1].flatMap((d) => [0, 1].map((p) => ({ yaw: yaw * 10, distance: d === 0 ? 0 : 99, pitch: p === 0 ? -9 : 9 }))),
  );

  it("keeps the camera of every exhibit inside its hall, clear of every plinth, in every orbit state", () => {
    const rects = PLINTHS.map(footprint);
    for (const e of EXHIBITS) {
      const focus = exhibitFocus(e.id);
      expect(focus, e.id).toBeDefined();
      const hall = HALLS[e.hall];
      for (const s of states) {
        const p = cameraPosition(focus!, s);
        expect(insideHall(hall!, p, CAMERA.clearance - 0.05), `${e.id} inside its hall`).toBe(true);
        for (const r of rects) expect(distanceToRect(p, r), `${e.id} clear of plinths`).toBeGreaterThanOrEqual(CAMERA.clearance - 0.05);
        expect(p.y).toBeGreaterThanOrEqual(0.5);
        expect(p.y).toBeLessThanOrEqual(HALL_HEIGHT - CAMERA.clearance + 1e-9);
      }
    }
  });

  it("looks at the plinth from the middle of its clear arc to begin with", () => {
    const f = exhibitFocus("E07")!;
    const p = cameraPosition(f, f.start);
    const plinth = PLINTHS[6]!;
    expect(Math.atan2(p.z - plinth.z, p.x - plinth.x)).toBeCloseTo(plinth.view.yaw, 6);
    expect(Math.hypot(p.x - plinth.x, p.z - plinth.z)).toBeCloseTo((plinth.view.radiusMin + plinth.view.radiusMax) / 2, 6);
    expect(f.target.y).toBeGreaterThan(plinth.plinth.height);
  });

  it("clamps an orbit to the arc, the distance range and the pitch range", () => {
    const f = exhibitFocus("E01")!;
    const c = clampOrbit(f, { yaw: 99, distance: 99, pitch: 99 });
    expect(c.yaw).toBe(f.halfSpan);
    expect(c.distance).toBe(f.distanceMax);
    expect(c.pitch).toBe(f.pitchMax);
    expect(f.halfSpan).toBeGreaterThanOrEqual((CAMERA.arcMinDeg / 2) * (Math.PI / 180) - 0.05);
  });

  it("keeps a stage camera outside the machine and inside the mezzanine railing, built or not", () => {
    const built = stageFocus(new Sphere(new Vector3(3, 5, -2), 1.5));
    const unbuilt = stageFocus(undefined);
    expect(unbuilt.target).toEqual({ x: MACHINE.x, y: MACHINE.height / 2, z: MACHINE.z });
    for (const f of [built, unbuilt]) {
      for (const s of states) {
        const p = cameraPosition(f, s);
        const r = Math.hypot(p.x - MACHINE.x, p.z - MACHINE.z);
        expect(r).toBeGreaterThanOrEqual(MACHINE.radius + 0.5);
        expect(r).toBeLessThanOrEqual(MEZZANINE.railingRadius);
        expect(p.y).toBeGreaterThan(0.5);
        expect(p.y).toBeLessThan(MACHINE.height);
      }
    }
  });

  it("puts every hall's exhibit within reach of the hall's own coordinates", () => {
    // hallToWorld and the plinth centres agree, so the focus target is the plinth centre.
    for (const p of PLINTHS) {
      const w = hallToWorld(HALLS.find((h) => h.id === p.hall)!, p.u, p.v);
      const f = exhibitFocus(p.id)!;
      expect(f.target.x).toBeCloseTo(w.x, 9);
      expect(f.target.z).toBeCloseTo(w.z, 9);
    }
  });
});
