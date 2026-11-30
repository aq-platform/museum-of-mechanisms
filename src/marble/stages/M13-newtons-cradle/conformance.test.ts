// @vitest-environment happy-dom
import { Mesh, MeshStandardMaterial } from "three";
import { beforeAll, expect, it } from "vitest";
import { installFakeCanvas } from "../../../../tests/exhibits/check";
import { createHeadlessMachine } from "../../harness";
import { stageLayout } from "../../layout";
import { createStagePlate } from "../../plate";
import { validateStages } from "../../validate";
import * as text from "../../../strings/M13";
import * as ui from "../../../strings/ui";
import { stage } from "./index";

beforeAll(installFakeCanvas);

it("M13 conforms to the pinned stage contract and R01, R07, R14, R16, R17, R28", async () => {
  const plan = stageLayout("M13");
  expect(() => validateStages([stage])).not.toThrow();
  expect(stage.entry).toEqual(plan.entry);
  expect(stage.exit).toEqual(plan.exit);
  expect(stage.volumes).toEqual(plan.volumes);
  expect(stage.holdZones).toEqual(plan.holdZones);
  expect(Object.keys(text.en).sort()).toEqual(Object.keys(text.es).sort());
  for (const language of [text.en, text.es]) {
    expect(language.name.length).toBeGreaterThan(0);
    const words = language.placard.trim().split(/\s+/).length;
    expect(words).toBeGreaterThanOrEqual(40);
    expect(words).toBeLessThanOrEqual(80);
    expect(language.summary.length).toBeGreaterThan(0);
    expect(language.summary).not.toContain("\n");
  }
  expect(stage.sound.pass).toEqual({ preset: "chime", pitch: 1.63, gain: 0.45 });
  const h = await createHeadlessMachine({ stages: [stage], strings: { "M13.ts": text, "ui.ts": ui }, search: "?seed=13" });
  const plate = createStagePlate(h.rt, "M13", stage.plate, () => h.machine.passCount("M13"));
  try {
    expect(plate.group.name).toBe("M13 plate");
    expect(h.machine.physics.impulseJoints.len()).toBe(5);
    h.rt.sim.sync(() => true);
    const materials = new Set<string>();
    h.rt.scene.getObjectByName("M13")!.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      expect(node.castShadow).toBe(true);
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        expect(material).toBeInstanceOf(MeshStandardMaterial);
        expect((material as MeshStandardMaterial).map).not.toBeNull();
        materials.add(material.name);
      }
    });
    expect([...materials].sort()).toEqual(["brass", "glass", "steel", "wood"]);
    h.rt.strings.setLang("es");
    plate.update();
    expect(h.rt.strings.get("M13", "name")).toBe(text.es.name);
    expect(h.rt.strings.get("M13", "summary")).toBe(text.es.summary);
  } finally { plate.dispose(); h.machine.physics.free(); }
});

it("holds its initial marble, rebuilds the ready mechanism deterministically, and reuses its meshes on reset (R22)", async () => {
  const h = await createHeadlessMachine({ stages: [stage], strings: { "M13.ts": text, "ui.ts": ui }, search: "?seed=13" });
  const snapshot = () => JSON.stringify(h.machine.marbles());
  const meshCount = () => {
    let count = 0;
    h.rt.scene.getObjectByName("M13")!.traverse((node) => { if (node instanceof Mesh) count++; });
    return count;
  };
  try {
    const count = meshCount();
    h.rt.sim.run(3);
    const settled = snapshot();
    h.rt.sim.run(30);
    expect(h.machine.stats()).toMatchObject({ lost: [], stuckEvents: [], portViolations: [] });
    expect(h.machine.passCount("M13")).toBe(0);
    h.rt.resetAll();
    h.rt.sim.run(3);
    h.rt.sim.sync(() => true);
    expect(snapshot()).toBe(settled);
    expect(meshCount()).toBe(count);
    expect(h.machine.physics.impulseJoints.len()).toBe(5);
    expect(h.rt.registry.metrics("M13")).toMatchObject({ relays: 0, nearHits: 0, farHits: 0, phase: "ready" });
  } finally { h.machine.physics.free(); }
});
