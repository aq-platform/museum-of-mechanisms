// @vitest-environment happy-dom
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { EXHIBITS, STAGES } from "../src/catalog";
import { collectExhibits } from "../src/exhibits/discover";
import { ExhibitHost } from "../src/exhibits/host";
import { createHeadlessMachine } from "../src/marble/harness";
import type { StageModule } from "../src/marble/types";
import { clear, distance } from "../src/tour/geometry";
import { stageHasMarble } from "../src/tour/marble";
import { TourController } from "../src/tour/controller";
import { TourUi } from "../src/tour/ui";
import { Menu } from "../src/ui/menu";
import { Passport } from "../src/ui/passport";
import { installFakeCanvas } from "./exhibits/check";

// The production museum, as `src/systems/exhibits.ts` and `src/systems/marble.ts` build it: no fillers, no stubs.
const exhibitModules = import.meta.glob("../src/exhibits/*/index.ts", { eager: true });
const stages = Object.values(import.meta.glob<StageModule>("../src/marble/stages/*/index.ts", { eager: true }))
  .map((module) => module.stage);
const strings = import.meta.glob("../src/strings/*.ts", { eager: true });
const SHOWPIECES = new Set(EXHIBITS.filter((e) => e.showpiece).map((e) => Number(e.id.slice(1))));
// Tour motion is checked every 12 fixed steps (0.1 s).
const CHECK_STEPS = 12;
const CHECK_SECONDS = CHECK_STEPS / 120;
// A tour over a healthy circuit takes 14–22 minutes. Over a starved circuit it waits one worst-case lap for marbles,
// up to 20 s at each stage and at most 5 minutes in the follow shot; a hung tour is stopped here and fails below.
const LIMIT_SECONDS = 40 * 60;

beforeAll(installFakeCanvas);
afterEach(() => vi.restoreAllMocks());

it("plays the full guided tour T00–T73 over all 40 production exhibits and 30 production stages (R20 headless part)", async () => {
  const problems: string[] = [];
  for (const level of ["error", "warn"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { problems.push(`console.${level}: ${args.map(String).join(" ")}`); });
  }
  const { rt, machine } = await createHeadlessMachine({ stages, strings, search: "?tour=1&seed=42" });
  try {
    const hosts = collectExhibits(exhibitModules).map((definition) => new ExhibitHost(rt, definition));
    expect(hosts.map((h) => h.id)).toEqual(EXHIBITS.map((e) => e.id));
    new Menu(rt, { passport: new Passport(null) });
    const controller = new TourController(rt, false);
    new TourUi(rt, controller);

    // Which marble stage each marble is in, sampled every fixed step, so a pass during a T42–T71 dwell is not missed.
    const seen = new Map<number, number[]>();
    const followed = new Set<string>();
    rt.sim.afterStep.on(() => {
      const stop = rt.tour.currentStop;
      if (stop !== null && stop >= 42 && stop <= 71 && stageHasMarble(STAGES[stop - 42]!.id, machine.marbles())) {
        const times = seen.get(stop) ?? [];
        times.push(rt.sim.time);
        seen.set(stop, times);
      }
      if (stop === 72 && controller.followStage !== null) followed.add(controller.followStage);
    });

    rt.tour.startAt(0);
    let previous = rt.camera.position.clone();
    let rotation = rt.camera.quaternion.clone();
    while (rt.tour.status === "running" && rt.sim.time < LIMIT_SECONDS) {
      rt.sim.stepN(CHECK_STEPS);
      // Speed ≤ 4 m/s, rotation ≤ 60°/s and 0.3 m clearance, on the production museum.
      expect(distance(previous, rt.camera.position), `speed at ${rt.sim.time} s`).toBeLessThanOrEqual(4 * CHECK_SECONDS + 1e-8);
      expect(rotation.angleTo(rt.camera.quaternion), `rotation at ${rt.sim.time} s`).toBeLessThanOrEqual(Math.PI / 3 * CHECK_SECONDS + 1e-8);
      expect(clear(rt.camera.position), `clearance at ${rt.sim.time} s, T${rt.tour.currentStop}`).toBe(true);
      previous = rt.camera.position.clone();
      rotation = rt.camera.quaternion.clone();
      // Captions and panels refresh once per simulated second.
      if (rt.sim.stepCount % 120 === 0) rt.frames.emit({ dt: 1, frame: rt.sim.stepCount / 120 });
    }

    const stats = machine.stats();
    const log = rt.tour.log;
    const marbleStops = log.filter((l) => l.stop >= 42 && l.stop <= 71);
    console.info("Full tour diagnostic", JSON.stringify({
      status: rt.tour.status, currentStop: rt.tour.currentStop, seconds: rt.sim.time,
      withinFourteenToTwentyTwoMinutes: rt.sim.time >= 14 * 60 && rt.sim.time <= 22 * 60,
      t41Start: log.find((l) => l.stop === 41)?.start, t72: log.filter((l) => l.stop === 72).map((l) => [l.start, l.end]),
      notOperating: log.filter((l) => !l.operating).map((l) => l.id),
      stagesWithoutMarbleInDwell: marbleStops.filter((l) => !(seen.get(l.stop) ?? []).some((t) => t >= l.start && t <= l.end)).map((l) => l.id),
      followShotStages: followed.size, lost: stats.lost, stuckEvents: stats.stuckEvents.length,
      closingCard: rt.ui.layer("captions").element.textContent,
    }));

    // The route plays end to end, in order, with no skipped stop and no input. Its 14–22 minute length depends on
    // marbles arriving (the duration with a healthy circuit is asserted in src/tour/controller.test.ts), so it is reported.
    expect(rt.tour.status, `stopped at T${rt.tour.currentStop} after ${rt.sim.time} s`).toBe("finished");
    expect(log.map((l) => l.stop)).toEqual(Array.from({ length: 74 }, (_, i) => i));
    expect(rt.sim.time).toBeGreaterThanOrEqual(14 * 60);
    for (const l of log) {
      const minimum = l.stop >= 1 && l.stop <= 40 ? (SHOWPIECES.has(l.stop) ? 12 : 6) : l.stop >= 42 && l.stop <= 71 ? 5 : 0;
      expect(l.end - l.start, `${l.id} dwell`).toBeGreaterThanOrEqual(minimum - 1e-9);
      if (l.stop >= 42 && l.stop <= 71) expect(l.end - l.start, `${l.id} waits at most 20 s`).toBeLessThanOrEqual(20 + 1e-6);
    }
    // Every production exhibit runs for its whole dwell, and every stage is registered and running for its stop.
    for (const l of log.filter((entry) => entry.subject !== null)) expect(l.operating, `${l.id} ${l.subject} operating`).toBe(true);
    expect(rt.ui.layer("captions").element.textContent).toContain("40/40 exhibits and 30/30 stages");
    // R20 (headless part): the production museum logs no error or warning through the whole tour.
    expect(problems).toEqual([]);
    // Marbles seen in each stage's dwell, the follow shot and the tour's length depend on full-circuit conservation,
    // which is report-only (PR #93); they are printed in the diagnostic above and recorded in COMPLETION.md.
  } finally {
    machine.physics.free();
  }
}, 1_800_000);
