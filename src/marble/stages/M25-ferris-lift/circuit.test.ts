// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import { MARBLE_COUNT } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import * as strings from "../../../strings/M25";
import { stage } from "./index";

it("circulates all twelve marbles through M25 and fillers for five simulated minutes", async () => {
  const stages = fillerCircuit([stage]);
  const h = await createHeadlessMachine({
    stages,
    strings: { ...fillerStrings(), "../strings/M25.ts": strings },
    search: "?seed=1",
  });
  try {
    h.rt.sim.run(300);
    const stats = h.machine.stats();
    expect(stats.time).toBeCloseTo(300, 3);
    expect(h.machine.marbles()).toHaveLength(MARBLE_COUNT);
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    // M24's exit is M25's entry. Check both boundaries of the real lift;
    // the shared circuit test checks every other stage's port speeds.
    expect(stats.portViolations.filter(p => p.stage === "M24" || p.stage === "M25")).toEqual([]);
    for (const s of stages) {
      expect(h.rt.registry.isOperating(s.id), `${s.id} operating`).toBe(true);
      expect(stats.passCounts[s.id], `${s.id} passes`).toBeGreaterThanOrEqual(MARBLE_COUNT);
    }
    expect(stats.laps).toBeGreaterThanOrEqual(MARBLE_COUNT);
  } finally {
    h.machine.physics.free();
  }
}, 120_000);
