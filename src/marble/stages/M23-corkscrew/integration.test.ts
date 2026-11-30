// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { STAGES } from "../../../catalog";
import { createHeadlessMachine } from "../../harness";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import * as strings from "../../../strings/M23";
import { stage } from "./index";

it("M23 transfers the complete circulating population through a five-minute circuit with fillers", async () => {
  const h = await createHeadlessMachine({ stages: fillerCircuit([stage]), search: "?seed=42",
    strings: { ...fillerStrings(STAGES.map((s) => s.id).filter((id) => id !== "M23")), "../strings/M23.ts": strings } });
  try {
    h.rt.sim.run(300);
    const stats = h.machine.stats();
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    for (const s of STAGES) expect(stats.passCounts[s.id], s.id).toBeGreaterThanOrEqual(12);
  } finally { h.machine.physics.free(); }
});
