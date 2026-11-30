// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { MARBLE_COUNT } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import { stage as stairs } from "../M04-xylophone-stairs";
import { stage } from "./index";
import * as stairStrings from "../../../strings/M04";
import * as loopStrings from "../../../strings/M05";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";

// Reuse the twelve circulating bodies: unlike isolated source/sink tests, their
// IDs return to M05 after its carriers have driven, returned and parked.
it("circulates through the real M04-to-M05 handoff and fillers for five minutes", async () => {
  const stages = fillerCircuit([stairs, stage]);
  const h = await createHeadlessMachine({
    search: "?seed=42",
    stages,
    strings: {
      ...fillerStrings(stages.filter(s => s.id !== stairs.id && s.id !== stage.id).map(s => s.id)),
      "../strings/M04.ts": stairStrings,
      "../strings/M05.ts": loopStrings,
    },
  });
  try {
    h.rt.sim.run(300);
    const stats = h.machine.stats();
    expect(stats.time).toBeCloseTo(300, 3);
    expect(h.machine.marbles()).toHaveLength(MARBLE_COUNT);
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations).toEqual([]);
    for (const s of stages) {
      expect(stats.passCounts[s.id], `${s.id} passes`).toBeGreaterThanOrEqual(MARBLE_COUNT);
    }
    expect(stats.laps).toBeGreaterThanOrEqual(MARBLE_COUNT);
  } finally {
    h.machine.physics.free();
    h.rt.materials.dispose();
  }
}, 120_000);
