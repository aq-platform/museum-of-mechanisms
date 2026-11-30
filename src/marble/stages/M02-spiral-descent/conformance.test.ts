// @vitest-environment happy-dom
import { Mesh, MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";
import { createRuntime } from "../../../core/runtime";
import { itemRow } from "../../../interface/items";
import * as strings from "../../../strings/M02";
import { createHeadlessMachine } from "../../harness";
import { validateStages } from "../../validate";
import { LAYOUT } from "./geometry";
import { stage } from "./index";

describe("M02 stage conformance (R01, R07, R14, R16, R17)", () => {
  it("supplies bilingual placards and one-line directory/About summaries", () => {
    expect(Object.keys(strings.en).sort()).toEqual(Object.keys(strings.es).sort());
    expect(strings.en.name).not.toBe(strings.es["name"]);
    expect(strings.en.placard).not.toBe(strings.es["placard"]);
    for (const lang of [strings.en, strings.es]) {
      expect(lang["name"].trim().length).toBeGreaterThan(0);
      const words = lang["placard"].trim().split(/\s+/).length;
      expect(words).toBeGreaterThanOrEqual(40);
      expect(words).toBeLessThanOrEqual(80);
      expect(lang["summary"].trim().length).toBeGreaterThan(0);
      expect(lang["summary"]).not.toMatch(/[\r\n]/);
    }
  });

  it("uses the assigned ports and volumes, a visible plate and a synthesized pass sound", () => {
    expect(() => validateStages([stage])).not.toThrow();
    expect(stage.id).toBe("M02");
    expect(stage.entry).toEqual(LAYOUT.entry);
    expect(stage.exit).toEqual(LAYOUT.exit);
    expect(stage.volumes).toEqual(LAYOUT.volumes);
    expect(stage.plate.position.y).toBeGreaterThan(LAYOUT.exit.position.y);
    expect(stage.plate.yaw).toBeCloseTo(Math.PI / 2 - LAYOUT.view.yaw);
    expect(stage.sound.pass).toMatchObject({ preset: "chime" });
    expect(stage.sound.pass.gain).toBeGreaterThan(0);
  });

  it("shows the translated name and summary in the directory and About listing", () => {
    const rt = createRuntime({ search: "", stringModules: { "../strings/M02.ts": strings }, uiRoot: document.createElement("div") });
    expect(itemRow(rt, "M02")).toMatchObject({ name: strings.en.name, summary: strings.en.summary });
    rt.strings.setLang("es");
    expect(itemRow(rt, "M02")).toMatchObject({ name: strings.es["name"], summary: strings.es["summary"] });
  });

  it("casts shadows and uses textured steel and brass for all stage meshes", async () => {
    const h = await createHeadlessMachine({ stages: [stage], strings: { "../strings/M02.ts": strings } });
    try {
      const root = h.rt.scene.getObjectByName("M02");
      expect(root).toBeDefined();
      const materials = new Set<string>();
      let meshes = 0;
      root?.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        meshes++;
        expect(object.castShadow, object.name).toBe(true);
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          expect(material).toBeInstanceOf(MeshStandardMaterial);
          expect((material as MeshStandardMaterial).map).not.toBeNull();
          expect(["steel", "brass"]).toContain(material.name);
          materials.add(material.name);
        }
      });
      expect(meshes).toBeGreaterThan(2);
      expect([...materials].sort()).toEqual(["brass", "steel"]);
    } finally {
      h.machine.physics.free();
    }
  });
});
