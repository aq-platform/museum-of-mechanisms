// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { STAGES } from "../../../catalog";
import * as strings from "../../../strings/M02";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import { MARBLE_COUNT } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import { stage } from "./index";

it("circulates all twelve marbles through M02 and fillers for five minutes", async () => {
  const h = await createHeadlessMachine({
    stages: fillerCircuit([stage]),
    strings: {
      ...fillerStrings(STAGES.map((s) => s.id).filter((id) => id !== stage.id)),
      "../strings/M02.ts": strings,
    },
    search: "?seed=2",
  });
  try {
    h.rt.sim.run(300);
    const stats = h.machine.stats();
    expect(stats.time).toBeCloseTo(300, 3);
    expect(h.machine.marbles()).toHaveLength(MARBLE_COUNT);
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    for (const { id } of STAGES) {
      expect(h.rt.registry.isOperating(id), `${id} operating`).toBe(true);
      expect(stats.passCounts[id], `${id} passes`).toBeGreaterThanOrEqual(MARBLE_COUNT);
    }
    expect(stats.laps).toBeGreaterThanOrEqual(MARBLE_COUNT);
  } finally {
    h.machine.physics.free();
  }
}, 30_000);
