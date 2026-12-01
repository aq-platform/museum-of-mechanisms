import { describe, expect, it } from "vitest";
import { STAGES } from "../../src/catalog";
import { lapBudget, worstCaseLap } from "../../src/marble/layout";
import type { PassEvent } from "../../src/marble/tracker";
import { auditPasses, lapTimeViolations, stalledLaps } from "./audit";

const pass = (stage: string, time: number, marble = 0): PassEvent => ({ stage, time, marble, speed: 0.55 });
const circuit = (seconds: number, marble = 0): PassEvent[] => [pass("M30", 50, marble),
  ...STAGES.map((stage, i) => pass(stage.id, 50 + seconds * (i + 1) / 30, marble))];

describe("R27 lap timing", () => {
  it("requires a 3–5 minute lap, including both boundaries", () => {
    const laps = [179, 180, 240, 300, 301].flatMap((seconds, marble) => auditPasses(circuit(seconds, marble)).laps);
    expect(laps).toHaveLength(5);
    expect(lapTimeViolations(laps).map((lap) => lap.seconds)).toEqual([179, 301]);
    expect(lapTimeViolations(laps.filter((lap) => lap.seconds >= 180 && lap.seconds <= 300))).toEqual([]);
  });

  it("fits the layout's normal and worst-case lap budgets inside 3–5 minutes", () => {
    expect(lapBudget()).toBeGreaterThanOrEqual(180);
    expect(worstCaseLap()).toBeLessThanOrEqual(300);
    expect(worstCaseLap()).toBeGreaterThanOrEqual(lapBudget());
  });

  it("excludes startup waits, partial circuits, missing stages and repeated exit crossings", () => {
    expect(auditPasses([pass("M13", 2), pass("M30", 20)]).laps).toEqual([]);
    const missing = circuit(240).filter((event) => event.stage !== "M08");
    expect(auditPasses(missing).laps).toEqual([]);
    const repeated = circuit(240);
    repeated.splice(4, 0, pass("M03", 75));
    expect(auditPasses(repeated).laps).toEqual([]);
    expect(auditPasses(repeated).sequenceErrors).toHaveLength(1);
  });

  it("times each marble separately, reports transit overruns and recovers at the next M30", () => {
    const interleaved = [...circuit(240, 0), ...circuit(300, 1)].sort((a, b) => a.time - b.time);
    expect(auditPasses(interleaved).laps.map((lap) => [lap.marble, lap.seconds])).toEqual([[0, 240], [1, 300]]);
    const events = [pass("M30", 0), pass("M01", 32), pass("M03", 40), ...circuit(240)];
    const audit = auditPasses(events);
    expect(audit.budgetOverruns).toContainEqual({ marble: 0, stage: "M01", start: 0, end: 32, seconds: 32, budget: 31 });
    expect(audit.sequenceErrors.map((event) => event.stage)).toEqual(["M03", "M30"]);
    expect(audit.laps).toEqual([{ marble: 0, start: 50, seconds: 240 }]);
  });
  it("reports a starvation stall separately without accepting its lap time as compliant", () => {
    const passes = circuit(240);
    // Waiting for a missing arrival in M13 adds 100 s to this marble's circuit.
    const delayed = passes.map((event, i) => i >= 13 ? { ...event, time: event.time + 100 } : event);
    const audit = auditPasses(delayed);
    expect(audit.laps).toEqual([{ marble: 0, start: 50, seconds: 340 }]);
    expect(lapTimeViolations(audit.laps)).toEqual(audit.laps);
    expect(stalledLaps(audit)).toEqual(audit.laps);
    expect(stalledLaps(auditPasses(circuit(240)))).toEqual([]);
  });

});
