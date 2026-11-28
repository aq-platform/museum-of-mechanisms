// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Mesh, MeshStandardMaterial, Vector3 } from "three";
import type { Object3D } from "three";
import { createRuntime } from "../core/runtime";
import type { Runtime } from "../core/runtime";
import * as ui from "../strings/ui";
import { HALLS, LOBBY, MEZZANINE, PLINTHS } from "../layout";
import { buildBuilding } from "./build";
import { LAMP_LIGHTS, LOOKS } from "./daynight";
import { FLOOR_PATTERNS, drawFloor, drawWall, WALL_STYLE } from "./patterns";
import type { FloorPattern } from "./patterns";

/** A 2D context that records every call, so patterns can be tested without a canvas implementation. */
function recorder(): { ctx: CanvasRenderingContext2D; calls: string[] } {
  const calls: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, name: string) => {
        if (name === "measureText") return (s: string) => ({ width: s.length * 10 });
        return (...args: unknown[]) => {
          calls.push(`${name}(${args.map((a) => (typeof a === "number" ? a.toFixed(1) : String(a))).join(",")})`);
        };
      },
      set: (_t, name: string, value: unknown) => {
        calls.push(`${name}=${String(value)}`);
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

function runtime(): Runtime {
  return createRuntime({ search: "", stringModules: { "../strings/ui.ts": ui }, uiRoot: document.createElement("div") });
}

let drawn: string[] = [];
beforeEach(() => {
  const shared = recorder();
  drawn = shared.calls;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => shared.ctx) as never);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("floor and wall patterns", () => {
  it("draws seven different floor patterns, one for each space", () => {
    const seen = new Map<string, FloorPattern>();
    for (const p of FLOOR_PATTERNS) {
      const { ctx, calls } = recorder();
      drawFloor(ctx, p, 512, 0xc9a24b);
      expect(calls.length, p).toBeGreaterThan(5);
      const signature = calls.join("|");
      expect(seen.get(signature), `${p} repeats ${seen.get(signature)}`).toBeUndefined();
      seen.set(signature, p);
    }
    expect(new Set([LOBBY, ...HALLS].map((h) => h.floorPattern)).size).toBe(6);
    for (const h of [LOBBY, ...HALLS]) expect(FLOOR_PATTERNS).toContain(h.floorPattern);
    expect(FLOOR_PATTERNS).toContain("compass-star");
  });

  it("draws a wall style for the lobby and every hall", () => {
    for (const h of [LOBBY, ...HALLS]) {
      const style = WALL_STYLE[h.id];
      expect(style, h.id).toBeDefined();
      const { ctx, calls } = recorder();
      drawWall(ctx, style as NonNullable<typeof style>, 512, h.theme);
      expect(calls.length).toBeGreaterThan(3);
    }
  });
});

describe("the building scene", () => {
  it("mounts a plinth for each of the 40 exhibits, with a mount point at the plinth top", () => {
    const rt = runtime();
    const b = buildBuilding(rt);
    expect(b.fixtures.mounts.size).toBe(40);
    for (const p of PLINTHS) {
      const mount = rt.scene.getObjectByName(`mount:${p.id}`);
      expect(mount, p.id).toBeDefined();
      const world = (mount as Object3D).getWorldPosition(new Vector3());
      expect(world.x).toBeCloseTo(p.x, 9);
      expect(world.z).toBeCloseTo(p.z, 9);
      expect(world.y).toBeCloseTo(p.plinth.height, 9);
    }
  });

  it("builds the rotunda with a dome, the mezzanine, two staircases, a title sign per space and a lobby entrance", () => {
    const rt = runtime();
    buildBuilding(rt);
    expect(rt.scene.getObjectByName("dome")).toBeDefined();
    expect(rt.scene.getObjectByName("mezzanine")).toBeDefined();
    expect(rt.scene.getObjectByName("stairs-east")).toBeDefined();
    expect(rt.scene.getObjectByName("stairs-west")).toBeDefined();
    for (const h of [LOBBY, ...HALLS]) expect(rt.scene.getObjectByName(`hall:${h.id}`), h.id).toBeDefined();
    expect(rt.scene.getObjectByName("signs")?.children).toHaveLength(6);
  });

  it("marks floors, the mezzanine and the steps as places to walk to", () => {
    const rt = runtime();
    const b = buildBuilding(rt);
    expect(b.walkable.length).toBe(1 + 6 + 1 + 2);
    expect(b.walkable.every((m) => (m as Mesh).isMesh)).toBe(true);
  });

  it("uses only coloured, textured or shared materials: nothing renders in a default grey", () => {
    const rt = runtime();
    const b = buildBuilding(rt);
    const shared = new Set(["brass", "steel", "wood", "glass"].map((k) => rt.materials.get(k as "brass")));
    const grey = 0xffffff;
    const meshes: Mesh[] = [];
    b.shell.group.traverse((o) => void ((o as Mesh).isMesh && meshes.push(o as Mesh)));
    b.fixtures.group.traverse((o) => void ((o as Mesh).isMesh && meshes.push(o as Mesh)));
    expect(meshes.length).toBeGreaterThan(100);
    for (const m of meshes) {
      const mat = m.material as MeshStandardMaterial;
      const glass = mat.name === "glass";
      const ok = shared.has(mat) || glass || mat.map !== null || (mat.color !== undefined && mat.color.getHex() !== grey);
      expect(ok, m.name || mat.name).toBe(true);
    }
  });

  it("adds a fixed set of lights whatever the time of day, so toggling never recompiles a shader", () => {
    const rt = runtime();
    const b = buildBuilding(rt);
    const lights = (): number => {
      let n = 0;
      rt.scene.traverse((o) => void ((o as { isLight?: boolean }).isLight === true && n++));
      return n;
    };
    const before = lights();
    expect(before).toBe(8 + 2 + LAMP_LIGHTS);
    b.lighting.set("night");
    expect(lights()).toBe(before);
    b.lighting.toggle();
    expect(b.lighting.time).toBe("day");
    expect(lights()).toBe(before);
  });

  it("makes night lighting depend on the spotlights and lamps rather than the sun", () => {
    const rt = runtime();
    const b = buildBuilding(rt);
    expect(b.lighting.sun.intensity).toBe(LOOKS.day.sun.intensity);
    expect(b.lighting.lamps.every((l) => l.intensity === 0)).toBe(true);
    b.lighting.set("night");
    expect(b.lighting.sun.intensity).toBeLessThan(LOOKS.day.sun.intensity / 5);
    expect(b.lighting.sky.intensity).toBeLessThan(LOOKS.day.skyFill.intensity / 3);
    expect(b.lighting.lamps.every((l) => l.intensity > 0)).toBe(true);
    expect(b.fixtures.bulbs.emissiveIntensity).toBeGreaterThan(1);
    expect(rt.scene.environmentIntensity).toBeLessThan(LOOKS.day.environment);
    expect(rt.lights.spots.length).toBe(8);
    expect(rt.lights.spots.some((s) => s.castShadow)).toBe(true);
  });

  it("points the lamp lights at the lamps nearest the camera", () => {
    const rt = runtime();
    const b = buildBuilding(rt);
    const near = b.fixtures.lamps[10] as Vector3;
    b.lighting.update({ x: near.x, y: 1.7, z: near.z });
    expect(b.lighting.lamps.some((l) => l.position.equals(near))).toBe(true);
  });

  it("retitles the signs when the language changes", () => {
    const rt = runtime();
    buildBuilding(rt);
    expect(drawn.some((c) => c.startsWith("fillText(Hall of Timekeeping"))).toBe(true);
    drawn.length = 0;
    rt.strings.setLang("es");
    for (const h of [LOBBY, ...HALLS]) expect(drawn.some((c) => c.startsWith(`fillText(${rt.strings.ui(`hall.${h.id}`)}`)), h.id).toBe(true);
    expect(drawn.some((c) => c.startsWith("fillText(Sala de la Medida del Tiempo"))).toBe(true);
  });

  it("keeps the mezzanine slab at 5 m", () => {
    const rt = runtime();
    buildBuilding(rt);
    const slab = rt.scene.getObjectByName("mezzanine") as Mesh;
    slab.updateMatrixWorld(true);
    slab.geometry.computeBoundingBox();
    const box = slab.geometry.boundingBox;
    expect(box).not.toBeNull();
    expect(slab.position.y + (box?.max.z ?? 0)).toBeCloseTo(MEZZANINE.height, 5);
  });
});
