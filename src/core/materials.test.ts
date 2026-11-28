import { DataTexture, MeshPhysicalMaterial } from "three";
import { describe, expect, it } from "vitest";
import { MATERIAL_KINDS, Materials } from "./materials";

describe("Materials", () => {
  it("provides brass, steel, wood and glass, each shared and coloured (never a default grey)", () => {
    const m = new Materials();
    expect(MATERIAL_KINDS).toEqual(["brass", "steel", "wood", "glass"]);
    for (const kind of MATERIAL_KINDS) {
      expect(m.get(kind)).toBe(m.get(kind));
      expect(m.get(kind).name).toBe(kind);
      expect(m.get(kind).color.getHex()).not.toBe(0xffffff);
    }
    expect(m.get("brass").metalness).toBeGreaterThan(0.5);
    expect(m.get("wood").metalness).toBe(0);
    expect(m.get("glass")).toBeInstanceOf(MeshPhysicalMaterial);
    expect(m.get("glass").transparent).toBe(true);
  });

  it("accepts generated textures later", () => {
    const m = new Materials();
    const tex = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const before = m.get("wood").version;
    m.setMaps("wood", { map: tex });
    expect(m.get("wood").map).toBe(tex);
    expect(m.get("wood").version).toBeGreaterThan(before);
  });
});
