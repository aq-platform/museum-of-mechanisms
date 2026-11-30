// @vitest-environment happy-dom
import { afterAll, beforeAll, expect, it } from "vitest";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import { STAGES } from "../../../catalog";
import * as strings from "../../../strings/M24";
import { MARBLE_COUNT } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import type { Headless } from "../../harness";
import { stage } from "./index";

let h: Headless;
beforeAll(async () => {
  h = await createHeadlessMachine({
    stages: fillerCircuit([stage]),
    strings: { ...fillerStrings(), "../strings/M24.ts": strings },
    search: "?seed=24",
  });
});
afterAll(() => {
  h?.machine.physics.free();
  h?.rt.materials.dispose();
});

// One continuous five-minute circuit, checked in chunks within the stage test's wall-time limit.
it.each([60, 120, 180, 240, 300])("keeps all twelve marbles circulating through M24 and fillers through %i seconds", (end) => {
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
