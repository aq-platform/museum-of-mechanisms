// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { createHeadlessMachine } from "../../harness";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import * as strings from "../../../strings/M03";
import { stage } from "./index";
import { stage as spiral } from "../M02-spiral-descent";
import { stage as stairs } from "../M04-xylophone-stairs";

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

it("M03 accepts the real spiral descent and releases onto the real xylophone stairs", async () => {
  const h = await createHeadlessMachine({
    stages: fillerCircuit([spiral, stage, stairs]),
    strings: { ...fillerStrings(), "../strings/M03.ts": strings },
    search: "?seed=1",
  });
  try {
    // Preserve the upstream marble's rolling spin and the downstream collisions;
    // isolated injections and removal at the exit cannot exercise these handoffs.
    h.rt.sim.run(120);
    const stats = h.machine.stats();
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    for (const id of ["M02", "M03", "M04"]) {
      expect(stats.passCounts[id], `${id} passes`).toBeGreaterThanOrEqual(12);
    }
    expect(h.rt.registry.metrics("M03")).toMatchObject({ left: 6, right: 6, carried: -1 });
  } finally {
    h.machine.physics.free();
  }
});
