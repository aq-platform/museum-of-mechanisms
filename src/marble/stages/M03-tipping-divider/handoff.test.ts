// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { createHeadlessMachine } from "../../harness";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import * as strings from "../../../strings/M03";
import { stage } from "./index";

it.each([1, 42])("M03 clears the outgoing marble before returning, including the M04 filler handoff (seed %i)", async (seed) => {
  const h = await createHeadlessMachine({
    stages: fillerCircuit([stage]),
    strings: { ...fillerStrings(), "../strings/M03.ts": strings },
    search: `?seed=${seed}`,
  });
  try {
    // Keep exited marbles in the world: removing them at the port hides a
    // returning cradle that strikes them on the next stage's rail.
    h.rt.sim.run(60);
    const stats = h.machine.stats();
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    expect(stats.passCounts.M03).toBeGreaterThanOrEqual(3);
    expect(stats.passCounts.M04).toBeGreaterThanOrEqual(3);
  } finally {
    h.machine.physics.free();
  }
});
