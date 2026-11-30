// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { createHeadlessMachine } from "../../harness";
import { stageLayout } from "../../layout";
import { fillerCircuit, fillerStage, fillerStrings } from "../../../../tests/fixtures/filler";

/**
 * M13 integration prerequisite: the shared filler must reach the pinned ports.
 * Use only existing fillers to isolate the connection from any M13 mechanism.
 * The all-filler ring is covered separately by tests/circuit.test.ts.
 */
it("connects the filler circuit to M13's pinned ports without losing marbles upstream", async () => {
  const h = await createHeadlessMachine({
    stages: fillerCircuit([fillerStage("M13", stageLayout("M13"))]),
    strings: fillerStrings(),
    search: "?seed=13",
  });
  try {
    // The pinned filler route reaches M12 after the initial magazine/lift traversal.
    h.rt.sim.run(120);
    const stats = h.machine.stats();
    const upstream = h.machine.passes().filter((p) => p.stage === "M12");
    // Include upstream passes in the assertion so a failure identifies an unreachable entry.
    expect(stats.lost, `M12 passes: ${upstream.length}`).toEqual([]);
    expect(upstream.length).toBeGreaterThan(0);
    expect(stats.stuckEvents).toEqual([]);
    expect(h.rt.registry.isOperating("M13")).toBe(true);
  } finally {
    h.machine.physics.free();
  }
});
