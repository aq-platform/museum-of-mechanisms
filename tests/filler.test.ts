// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { STAGES } from "../src/catalog";
import { MACHINE } from "../src/layout";
import { createHeadlessMachine } from "../src/marble/harness";
import { STAGE_LAYOUT } from "../src/marble/layout";
import { inBox } from "../src/marble/tracker";
import { validateStages } from "../src/marble/validate";
import { fillerCircuit, fillerPath, fillerStage, fillerStrings } from "./fixtures/filler";

describe("filler stages", () => {
  it("lie on the machine plan: ports, volumes and hold zones of every stage, inside the machine cylinder", () => {
    for (const plan of STAGE_LAYOUT) {
      const filler = fillerStage(plan.id);
      expect(filler.entry, plan.id).toEqual(plan.entry);
      expect(filler.exit, plan.id).toEqual(plan.exit);
      expect(filler.volumes, plan.id).toEqual(plan.volumes);
      for (const v of filler.volumes) {
        for (const x of [v.min.x, v.max.x]) {
          for (const z of [v.min.z, v.max.z]) {
            expect(Math.hypot(x - MACHINE.x, z - MACHINE.z), plan.id).toBeLessThanOrEqual(MACHINE.radius);
          }
        }
        expect(v.min.y, plan.id).toBeGreaterThanOrEqual(0);
        expect(v.max.y, plan.id).toBeLessThanOrEqual(MACHINE.height);
      }
    }
    expect(() => {
      validateStages(fillerCircuit());
    }).not.toThrow();
  });

  it("keep every point of every rail inside its own stage's volumes", () => {
    for (const plan of STAGE_LAYOUT) {
      const outside = fillerPath(plan.id).filter((p) => !plan.volumes.some((v) => inBox(p, v)));
      expect(outside, plan.id).toEqual([]);
    }
  });

  it("join up with a filler next to a stage built on the plan's ports, whichever stage that is", () => {
    for (const plan of STAGE_LAYOUT) {
      const built = { ...fillerStage(plan.id), entry: plan.entry, exit: plan.exit };
      expect(() => {
        validateStages(fillerCircuit([built]));
      }, plan.id).not.toThrow();
    }
  });

  it("carry every marble round every stage, M12 and M13 included, without losing or jamming one", async () => {
    const h = await createHeadlessMachine({ stages: fillerCircuit(), strings: fillerStrings() });
    h.rt.sim.run(120);
    const stats = h.machine.stats();
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    for (const s of STAGES) expect(stats.passCounts[s.id], s.id).toBeGreaterThan(0);
  });
});
