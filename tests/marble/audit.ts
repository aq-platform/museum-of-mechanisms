import { STAGES } from "../../src/catalog";
import { stageLayout } from "../../src/marble/layout";
import type { PassEvent } from "../../src/marble/tracker";

export interface Lap {
  readonly marble: number;
  readonly start: number;
  readonly seconds: number;
}

/** M30 releases a marble into M01. Startup releases and partial circuits are not completed laps. */
export function auditPasses(passes: readonly PassEvent[]) {
  const tracks = new Map<number, { start: number | null; next: number; previous: PassEvent }>();
  const laps: Lap[] = [];
  const budgetOverruns: { marble: number; stage: string; start: number; end: number; seconds: number; budget: number }[] = [];
  const sequenceErrors: PassEvent[] = [];
  for (const event of passes) {
    const track = tracks.get(event.marble);
    if (track) {
      const previousIndex = STAGES.findIndex((stage) => stage.id === track.previous.stage);
      const expected = STAGES[(previousIndex + 1) % STAGES.length]?.id;
      if (event.stage === expected) {
        const seconds = event.time - track.previous.time;
        const budget = stageLayout(event.stage).worstCase;
        if (seconds > budget) budgetOverruns.push({ marble: event.marble, stage: event.stage, start: track.previous.time, end: event.time, seconds, budget });
      } else sequenceErrors.push(event);
      if (track.start !== null) {
        if (event.stage !== STAGES[track.next]?.id) track.start = null;
        else {
          track.next++;
          if (track.next === STAGES.length) {
            laps.push({ marble: event.marble, start: track.start, seconds: event.time - track.start });
            track.start = null;
          }
        }
      }
    }
    // Every M30 crossing can start a new circuit, but only all 30 ordered exits can finish it.
    if (event.stage === "M30") tracks.set(event.marble, { start: event.time, next: 0, previous: event });
    else if (track) track.previous = event;
    else tracks.set(event.marble, { start: null, next: 0, previous: event });
  }
  return { laps, budgetOverruns, sequenceErrors };
}

export function lapTimeViolations(laps: readonly Lap[]): readonly Lap[] {
  return laps.filter((lap) => lap.seconds < 180 || lap.seconds > 300);
}

/** A holding mechanism missing its arrival deadline is a circuit stall, even inside a legal hold zone. */
export function stalledLaps(audit: ReturnType<typeof auditPasses>): readonly Lap[] {
  // The collector's deliberate minimum-period dwell is pacing, not arrival starvation.
  const holding = new Set(["M09", "M11", "M13", "M26"]);
  return audit.laps.filter((lap) => audit.budgetOverruns.some((event) => event.marble === lap.marble &&
    holding.has(event.stage) && event.start >= lap.start && event.end <= lap.start + lap.seconds));
}
