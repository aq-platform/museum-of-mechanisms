import { BoxGeometry, DataTexture, Mesh, MeshPhysicalMaterial, MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";
import { HALLS, LOBBY, ROTUNDA } from "../layout";
import { MATERIAL_KINDS, Materials, SURFACE_NAMES, WALL_SURFACES, surfacesOf } from "./materials";
import { TEXTURE_SIZE, fbm, hash2, periodicNoise } from "./textures";

const m = new Materials();

function expectTextured(mat: MeshStandardMaterial): void {
  for (const t of [mat.map, mat.roughnessMap, mat.bumpMap]) {
    expect(t).toBeInstanceOf(DataTexture);
    const data = (t as DataTexture).image.data as Uint8Array;
    expect(data.length).toBe(TEXTURE_SIZE * TEXTURE_SIZE * 4);
    // A real pattern, not a flat fill.
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4) seen.add(data[i]);
    expect(seen.size).toBeGreaterThan(1);
  }
  expect(mat.name).not.toBe("");
}

describe("Materials", () => {
  it("provides brass, steel, wood and glass, each shared and generated-textured", () => {
    expect(MATERIAL_KINDS).toEqual(["brass", "steel", "wood", "glass"]);
    for (const kind of MATERIAL_KINDS) {
      expect(m.get(kind)).toBe(m.get(kind));
      expect(m.get(kind).name).toBe(kind);
      expectTextured(m.get(kind));
    }
    expect(m.get("brass").metalness).toBeGreaterThan(0.5);
    expect(m.get("wood").metalness).toBe(0);
    expect(m.get("glass")).toBeInstanceOf(MeshPhysicalMaterial);
    expect(m.get("glass").transparent).toBe(true);
  });

  it("covers every floor pattern and wall of section 3's spaces", () => {
    for (const space of [{ id: "rotunda", floorPattern: ROTUNDA.floorPattern }, LOBBY, ...HALLS]) {
      const { floor, wall } = surfacesOf(space.id);
      expect(SURFACE_NAMES).toContain(floor);
      expect(SURFACE_NAMES).toContain(wall);
      expectTextured(m.surface(floor));
      expectTextured(m.surface(wall));
    }
    expect(Object.keys(WALL_SURFACES).sort()).toEqual(["rotunda", "lobby", ...HALLS.map((h) => h.id)].sort());
    expect(() => surfacesOf("attic")).toThrow();
  });

  it("generates a textured material for every surface name, with distinct names", () => {
    const names = new Set<string>();
    for (const name of SURFACE_NAMES) {
      const mat = m.surface(name);
      expect(m.surface(name)).toBe(mat);
      expect(mat.name).toBe(name);
      names.add(mat.name);
      expectTextured(mat);
    }
    expect(names.size).toBe(SURFACE_NAMES.length);
  });

  it("gives every mesh made through the API a textured, named material (never a default)", () => {
    const g = new BoxGeometry(1, 1, 1);
    const all = [...MATERIAL_KINDS, ...SURFACE_NAMES];
    for (const name of all) {
      const mesh = m.mesh(g, name);
      expect(mesh).toBeInstanceOf(Mesh);
      const mat = mesh.material as MeshStandardMaterial;
      expect(mat).toBeInstanceOf(MeshStandardMaterial);
      expect(mat.type).not.toBe("MeshBasicMaterial");
      expectTextured(mat);
      expect(mat.name).toBe(name);
    }
  });

  it("generates the same pixels every time", () => {
    const pixels = (): Uint8Array => (new Materials().get("wood").map as DataTexture).image.data as Uint8Array;
    expect(Array.from(pixels())).toEqual(Array.from(pixels()));
  });

  it("disposes without error and rebuilds on the next request", () => {
    const local = new Materials();
    const first = local.get("brass");
    local.dispose();
    expect(local.get("brass")).not.toBe(first);
  });
});

describe("texture noise", () => {
  it("is deterministic, in [0, 1) and tileable", () => {
    expect(hash2(3, 4, 5)).toBe(hash2(3, 4, 5));
    for (let i = 0; i < 50; i++) {
      const u = (i * 0.137) % 1;
      const v = (i * 0.311) % 1;
      const n = fbm(u, v, 4, 4, 9);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
      expect(periodicNoise(u, v, 4, 6, 1)).toBeCloseTo(periodicNoise(u + 1, v + 1, 4, 6, 1), 9);
    }
  });
});
