// @vitest-environment happy-dom
import { afterAll, beforeAll, expect, it } from "vitest";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import { STAGES } from "../../../catalog";
import * as strings from "../../../strings/M15";
import { MARBLE_COUNT } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import type { Headless } from "../../harness";
import { stage } from "./index";

let h: Headless;
beforeAll(async () => {
  h = await createHeadlessMachine({
    stages: fillerCircuit([stage]),
    strings: { ...fillerStrings(), "../strings/M15.ts": strings },
    search: "?seed=42",
  });
});
afterAll(() => h?.machine.physics.free());

// Check each half-minute of one continuous run, keeping each headless check under 30 s.
it.each([30, 60, 90, 120, 150, 180, 210, 240, 270, 300])("keeps the M15 filler circuit healthy through %i simulated seconds", (end) => {
  h.rt.sim.run(end - h.machine.stats().time);
  const stats = h.machine.stats();
  expect(stats.time).toBeCloseTo(end, 3);
  expect(h.machine.marbles()).toHaveLength(MARBLE_COUNT);
  expect(stats.lost).toEqual([]);
  expect(stats.stuckEvents).toEqual([]);
  expect(stats.portViolations).toEqual([]);
  for (const { id } of STAGES) {
    expect(h.rt.registry.isOperating(id), `${id} operating`).toBe(true);
    if (end === 300) expect(stats.passCounts[id], `${id} passes`).toBeGreaterThanOrEqual(MARBLE_COUNT);
  }
  if (end === 300) expect(stats.laps).toBeGreaterThanOrEqual(MARBLE_COUNT);
});
