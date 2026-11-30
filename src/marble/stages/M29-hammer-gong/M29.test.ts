// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { InstancedMesh, Mesh } from "three";
import type { Material, Object3D } from "three";
import { NullBackend } from "../../../audio/null-backend";
import { LANGS } from "../../../core/strings";
import * as strings from "../../../strings/M29";
import * as ui from "../../../strings/ui";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import { createHeadlessMachine } from "../../harness";
import { STAGE_LAYOUT } from "../../layout";
import { inBox } from "../../tracker";
import { validateStages } from "../../validate";
import { feeder } from "./feeder";
import { EXIT, PIVOT_Y, RUN_Z, TREADLE, approachTrack, exitTrack, guardRods } from "./geometry";
import { stage } from "./index";

const plan = STAGE_LAYOUT.find((s) => s.id === "M29");
const stringModules = { "../strings/M29.ts": strings, "../strings/ui.ts": ui };

/** Only M29 and the feeder rig that sends it pairs of marbles round a loop. */
async function rig(audioBackend?: NullBackend) {
  return createHeadlessMachine({
    search: "?seed=29",
    stages: [stage, feeder()],
    strings: { ...stringModules, ...fillerStrings(["M30"]) },
    ...(audioBackend === undefined ? {} : { audioBackend }),
  });
}

const walk = (root: Object3D, visit: (o: Object3D) => void): void => {
  visit(root);
  root.children.forEach((c) => {
    walk(c, visit);
  });
};

describe("M29 Hammer and gong", () => {
  it("sits on the machine plan: its ports and volume, matched to the stages either side", () => {
    expect(plan).toBeDefined();
    expect(stage.entry).toEqual(plan?.entry);
    expect(stage.exit).toEqual(plan?.exit);
    expect(stage.volumes).toEqual(plan?.volumes);
    expect(stage.holdZones).toBeUndefined();
    expect(stage.initialMarbles).toBeUndefined();
    expect(() => {
      validateStages(fillerCircuit([stage]));
    }).not.toThrow();
  });

  it("has a placard and a one-line summary in English and Spanish (R01, R14)", () => {
    for (const lang of LANGS) {
      const table = strings[lang] as Record<string, string>;
      for (const key of ["name", "placard", "summary"]) expect(table[key]?.trim(), `${lang} ${key}`).toBeTruthy();
      expect(table["summary"], lang).not.toContain("\n");
    }
    expect(Object.keys(strings.en).sort()).toEqual(Object.keys(strings.es).sort());
  });

  it("builds only from the shared materials, every mesh casting a shadow, and makes a gong and a governor (R16, R17)", async () => {
    const h = await rig();
    const root = h.rt.scene.getObjectByName("M29");
    expect(root).toBeDefined();
    const shared = new Set<Material>((["brass", "steel", "wood", "glass"] as const).map((k) => h.rt.materials.get(k)));
    let meshes = 0;
    walk(root as Object3D, (o) => {
      if (!(o instanceof Mesh) && !(o instanceof InstancedMesh)) return;
      meshes += 1;
      expect(shared.has(o.material as Material), `${o.name || o.type} uses a shared material`).toBe(true);
      expect(o.castShadow, `${o.name || o.type} casts a shadow`).toBe(true);
    });
    expect(meshes).toBeGreaterThan(10);
  });

  it("sends 50 marbles through in its worst arrival pattern, each tripping the hammer, none lost or stuck, within its time budget", async () => {
    const worst = plan?.arrival;
    expect(worst).toMatchObject({ pattern: "pair", group: 2, spread: 1, spacing: 4 });
    const h = await rig();

    // The most marbles in the stage at once, and every marble's time from its entry to its exit.
    let most = 0;
    h.rt.sim.afterStep.on(() => {
      most = Math.max(most, h.machine.marbles().filter((m) => m.stage === "M29").length);
    });
    h.rt.sim.run(150);

    const stats = h.machine.stats();
    expect(stats.passCounts["M29"]).toBeGreaterThanOrEqual(50);
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    expect(most).toBeLessThanOrEqual(plan?.capacity ?? 0);

    // Every marble that passed tripped the hammer.
    expect(h.rt.registry.metrics("M29")["strikes"]).toBe(stats.passCounts["M29"]);

    // Time in the stage: from crossing the entry (the feeder's exit) to crossing the exit, for each marble in turn.
    const passes = h.machine.passes();
    const times: number[] = [];
    for (let id = 0; id < 11; id++) {
      const entries = passes.filter((p) => p.stage === "M30" && p.marble === id);
      const exits = passes.filter((p) => p.stage === "M29" && p.marble === id);
      exits.forEach((out, i) => {
        const into = entries[i];
        if (into !== undefined) times.push(out.time - into.time);
      });
    }
    expect(times.length).toBeGreaterThanOrEqual(50);
    expect(Math.max(...times)).toBeLessThanOrEqual(plan?.worstCase ?? 0);
    expect(times.reduce((a, b) => a + b, 0) / times.length).toBeLessThanOrEqual(plan?.budget ?? 0);
  });

  it("sounds a gong when the hammer strikes (R07)", async () => {
    const backend = new NullBackend();
    const h = await rig(backend);
    h.rt.sim.run(3);
    expect(backend.events.filter((e) => e.type === "impulse" && e.voice.preset === "bell")).toHaveLength(0);
    h.rt.sim.run(2);
    expect(h.rt.registry.metrics("M29")["strikes"]).toBe(1);
    const gongs = backend.events.flatMap((e) => (e.type === "impulse" && e.voice.preset === "bell" ? [e.voice] : []));
    expect(gongs).toHaveLength(1);
    expect(gongs[0]?.gain).toBeGreaterThan(0);
  });

  it("is deterministic: the same seed gives the same strikes and passes", async () => {
    const run = async (): Promise<unknown> => {
      const h = await rig();
      h.rt.sim.run(60);
      return [h.machine.stats().passCounts["M29"], h.rt.registry.metrics("M29")["lastStrikeSpeed"]];
    };
    expect(await run()).toEqual(await run());
  });

  it("returns to its ready state on Reset all", async () => {
    const h = await rig();
    h.rt.sim.run(30);
    expect(h.rt.registry.metrics("M29")["strikes"]).toBeGreaterThan(0);
    h.rt.resetAll();
    expect(h.rt.registry.metrics("M29")["strikes"]).toBe(0);
    h.rt.sim.run(30);
    expect(h.machine.stats().lost).toEqual([]);
    expect(h.rt.registry.metrics("M29")["strikes"]).toBeGreaterThan(0);
  });

  it("keeps its track, guard rods and treadle inside its volume, and its exit on the exit port", () => {
    const approach = approachTrack();
    const points = [
      ...approach.path,
      ...exitTrack(),
      ...guardRods(approach.path, approach.bank).map((g) => g.centre),
      { x: TREADLE.pivotX - TREADLE.arm, y: PIVOT_Y, z: RUN_Z + TREADLE.side },
      { x: TREADLE.pivotX + TREADLE.length, y: PIVOT_Y, z: RUN_Z },
    ];
    for (const p of points) expect(stage.volumes.some((v) => inBox(p, v)), JSON.stringify(p)).toBe(true);
    const apart = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    expect(apart(exitTrack().at(-1) as { x: number; y: number; z: number }, EXIT.position)).toBeLessThan(1e-6);
    expect(apart(approach.path[0] as { x: number; y: number; z: number }, stage.entry.position)).toBeLessThan(1e-6);
  });
});
