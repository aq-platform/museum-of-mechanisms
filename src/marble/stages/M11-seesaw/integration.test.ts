// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { createHeadlessMachine } from "../../harness";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import * as strings from "../../../strings/M11";
import { stage } from "./index";

it("transfers triples between the neighbouring fillers without loss, jams or port violations", async () => {
  const h = await createHeadlessMachine({
    stages: fillerCircuit([stage]),
    strings: { ...fillerStrings(), "M11.ts": strings },
    search: "?seed=11",
  });
  try {
    h.rt.sim.run(90);
    const stats = h.machine.stats();
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    expect(h.machine.passCount("M11")).toBeGreaterThanOrEqual(3);
    expect(h.machine.passCount("M12")).toBeGreaterThanOrEqual(3);
    expect(h.rt.registry.isOperating("M11")).toBe(true);
  } finally {
    h.machine.physics.free();
  }
});
