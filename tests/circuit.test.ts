// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { STAGES } from "../src/catalog";
import { MARBLE_COUNT } from "../src/marble/constants";
import { createHeadlessMachine } from "../src/marble/harness";
import type { StageModule } from "../src/marble/types";
import { fillerCircuit, fillerStrings } from "./fixtures/filler";

/** Every stage built so far; the rest of the circuit is filled with test-only fillers. */
const built = Object.values(import.meta.glob<StageModule>("../src/marble/stages/*/index.ts", { eager: true })).map((m) => m.stage);
const strings = import.meta.glob("../src/strings/*.ts", { eager: true });

describe("full circuit", () => {
  // 36,000 steps of the whole 30-stage world: about 50 s of wall time, most of it Rapier's own solver. It gets its own
  // budget with room for a loaded machine; stage tests keep the 30 s default.
  // Owner decision 2026-11-30: full-circuit marble conservation no longer gates stages or CI; a finished demo comes
  // first. The integration task (R27) runs this check and reports any lost or stuck marbles in COMPLETION.md.
  it.skip("runs the whole machine, real stages and fillers, for 5 simulated minutes without losing, jamming or mismatching a marble", async () => {
    const real = new Set(built.map((s) => s.id));
    const stages = fillerCircuit(built);
    expect(stages.map((s) => s.id)).toEqual(STAGES.map((s) => s.id));
    const h = await createHeadlessMachine({
      stages,
      strings: { ...strings, ...fillerStrings(STAGES.map((s) => s.id).filter((id) => !real.has(id))) },
    });

    h.rt.sim.run(300);

    const stats = h.machine.stats();
    expect(stats.time).toBeCloseTo(300, 3);
    expect(h.machine.marbles()).toHaveLength(MARBLE_COUNT);
    expect(stats.lost).toEqual([]);
    const stuckMarbles = h.machine.marbles().filter((m) => stats.stuckEvents.some((e) => e.marble === m.id));
    expect(stats.stuckEvents, JSON.stringify(stuckMarbles)).toEqual([]);
    // A port mismatch shows here: a stage that emits outside 0.3-0.8 m/s, or a marble that fails to cross to the next stage.
    expect(stats.portViolations).toEqual([]);
    for (const s of STAGES) {
      expect(h.rt.registry.isOperating(s.id), `${s.id} operating`).toBe(true);
      expect(stats.passCounts[s.id], `${s.id} passes`).toBeGreaterThanOrEqual(MARBLE_COUNT);
    }
    expect(stats.laps).toBeGreaterThanOrEqual(MARBLE_COUNT);
    h.machine.physics.free();
  }, 120_000);
});
