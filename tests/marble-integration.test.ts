// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { STAGES } from "../src/catalog";
import { MARBLE_COUNT } from "../src/marble/constants";
import { createHeadlessMachine } from "../src/marble/harness";
import type { Headless } from "../src/marble/harness";
import { STAGE_LAYOUT } from "../src/marble/layout";
import type { StageModule } from "../src/marble/types";
import { auditPasses, lapTimeViolations, stalledLaps } from "./marble/audit";

// Deliberately no fillers: module discovery is identical to the production machine.
const stages = Object.values(import.meta.glob<StageModule>("../src/marble/stages/*/index.ts", { eager: true }))
  .map((module) => module.stage).sort((a, b) => a.id.localeCompare(b.id));
const strings = import.meta.glob("../src/strings/*.ts", { eager: true });
const SECONDS = 30 * 60;
const CHECKPOINT = 5 * 60;

function snapshot(h: Headless) {
  const bodies: unknown[] = [];
  h.machine.physics.forEachRigidBody((body) => {
    bodies.push({ handle: body.handle, position: body.translation(), rotation: body.rotation(),
      velocity: body.linvel(), angularVelocity: body.angvel() });
  });
  // Include all mechanism bodies, metrics and port events, so a jammed circuit cannot make replay vacuous.
  return structuredClone({ bodies, marbles: h.machine.marbles(), stats: h.machine.stats(),
    passes: h.machine.passes(), metrics: STAGES.map(({ id }) => h.rt.registry.metrics(id)) });
}

function report(h: Headless, previous: Readonly<Record<string, number>>) {
  const stats = h.machine.stats();
  const audit = auditPasses(h.machine.passes());
  return { seconds: stats.time, lost: stats.lost, stuckEvents: stats.stuckEvents,
    passCounts: stats.passCounts, marbleStages: h.machine.marbles().map(({ id, stage }) => ({ id, stage })),
    notIncreasing: STAGES.filter(({ id }) => stats.passCounts[id]! <= (previous[id] ?? 0)).map(({ id }) => id),
    portViolations: stats.portViolations, ...audit,
    lapTimeViolations: lapTimeViolations(audit.laps), stalledLaps: stalledLaps(audit),
    marblesWithoutCompletedLap: h.machine.marbles().filter((marble) => !audit.laps.some((lap) => lap.marble === marble.id))
      .map(({ id, stage }) => ({ id, stage })) };
}

describe("R27 production circuit integration", () => {
  it("joins all 30 production stages on the layout's entry and exit ports", () => {
    expect(stages.map((stage) => stage.id)).toEqual(STAGES.map((stage) => stage.id));
    for (const [i, stage] of stages.entries()) {
      expect(stage.entry, `${stage.id} entry`).toEqual(STAGE_LAYOUT[i]!.entry);
      expect(stage.exit, `${stage.id} exit`).toEqual(STAGE_LAYOUT[i]!.exit);
    }
  });

  it("runs 30 minutes twice with seed 42, matches replay and checks completed laps take 3–5 minutes", async () => {
    const baseline: ReturnType<typeof snapshot>[] = [];
    for (let run = 0; run < 2; run++) {
      const h = await createHeadlessMachine({ stages, strings, search: "?seed=42" });
      let previous: Readonly<Record<string, number>> = {};
      try {
        for (let seconds = CHECKPOINT; seconds <= SECONDS; seconds += CHECKPOINT) {
          h.rt.sim.run(CHECKPOINT);
          expect(h.rt.sim.stepCount).toBe(seconds * 120);
          expect(h.machine.stats().time).toBeCloseTo(seconds, 5);
          expect(h.machine.marbles()).toHaveLength(MARBLE_COUNT);
          for (const { id } of STAGES) expect(h.rt.registry.isOperating(id), `${id} operating`).toBe(true);
          const state = snapshot(h);
          if (run === 0) {
            baseline.push(state);
            const diagnostic = report(h, previous);
            console.info("R27 production diagnostic", JSON.stringify(diagnostic));
            // Owner decision (PR #93): conservation/jams are reported, not CI failures.
            // The audit retains every timing violation, including those caused by stalls.
            previous = state.stats.passCounts;
          } else expect(state, `seed 42 replay at ${seconds} s`).toEqual(baseline[seconds / CHECKPOINT - 1]);
          // Let Vitest flush diagnostics between chunks; the simulation still advances only at 120 Hz.
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } finally {
        h.machine.physics.free();
      }
    }
    expect(baseline).toHaveLength(SECONDS / CHECKPOINT);
    const audit = auditPasses(baseline.at(-1)!.passes);
    const stalled = new Set(stalledLaps(audit));
    // PR #93 makes circuit stalls report-only, including laps delayed by missing arrivals.
    // Keep the minimum-period interlock strict for every completed lap, and both bounds for unstalled laps.
    expect(audit.laps.filter((lap) => lap.seconds < 180)).toEqual([]);
    expect(lapTimeViolations(audit.laps.filter((lap) => !stalled.has(lap)))).toEqual([]);
  }, 900_000);
});
