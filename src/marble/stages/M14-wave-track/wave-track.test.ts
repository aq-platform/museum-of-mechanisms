// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { fillerStrings } from "../../../../tests/fixtures/filler";
import { NullBackend } from "../../../audio/null-backend";
import { MARBLE, PORT_SPEED } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import { stageLayout } from "../../layout";
import { RAIL } from "../../rail";
import type { MarbleHandle, StageDefinition, Vec3Like } from "../../types";
import { validateStages } from "../../validate";
import { stage } from "./index";
import { ENTRY, EXIT, WAVES, wavePath } from "./track";

const layout = stageLayout("M14");
const strings = import.meta.glob("../../../strings/*.ts", { eager: true });

/** Rolling radius of a marble on the standard rail: the distance of the rod contacts from the marble's axis. */
const ROLL_RADIUS = Math.sqrt(MARBLE.radius ** 2 - ((RAIL.gauge / 2) * (MARBLE.radius / (MARBLE.radius + RAIL.rodRadius))) ** 2);

/**
 * A test rig around M14: stand-ins for M13 and M30 that only hold the twelve marbles on a floor, and a feeder that sets a
 * marble on M14's entry port at a chosen speed. The marble then runs M14 on physics alone; once it has passed the exit it
 * is parked again. (The shared filler cannot bridge the 3.4 m between its ring and M14's ports.)
 */
function holder(id: "M13" | "M30", slots: readonly Vec3Like[], sink: { marbles: () => readonly MarbleHandle[] }): StageDefinition {
  const plan = stageLayout(id);
  return {
    id,
    entry: plan.entry,
    exit: plan.exit,
    volumes: plan.volumes,
    ...(plan.holdZones === undefined ? {} : { holdZones: plan.holdZones }),
    initialMarbles: slots,
    plate: { position: { x: 0, y: 1, z: 0 }, yaw: 0 },
    sound: { pass: { preset: "tick" } },
    create: (ctx) => {
      sink.marbles = ctx.marbles;
      return {
      build(world) {
        for (const s of slots) {
          const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.fixed().setTranslation(s.x, s.y - MARBLE.radius - 0.01, s.z));
          world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.03, 0.01, 0.03), body);
        }
      },
      step() {},
      };
    },
  };
}

const PARKED: readonly Vec3Like[] = [
  { x: -2.6, y: 5.4, z: 2.6 },
  ...Array.from({ length: 11 }, (_, i) => ({ x: 3.55 + 0.25 * (i % 4), y: 0.3, z: 0.9 + 0.35 * Math.floor(i / 4) })),
];

async function rig(search = "", audioBackend?: NullBackend) {
  const sink = { marbles: (): readonly MarbleHandle[] => [] };
  const h = await createHeadlessMachine({
    stages: [holder("M13", PARKED.slice(0, 1), sink), stage, holder("M30", PARKED.slice(1), sink)],
    strings: { ...strings, ...fillerStrings(["M13", "M30"]) },
    search,
    ...(audioBackend === undefined ? {} : { audioBackend }),
  });
  return { ...h, marbles: () => sink.marbles() };
}

interface Trial {
  readonly marble: number;
  readonly speed: number;
  readonly start: number;
}

/**
 * Feeds `count` marbles into M14, one every `spacing` seconds, entering at `speedOf(i)`; runs until every one has passed.
 * Returns each marble's transit time and exit speed.
 */
async function feed(
  h: Awaited<ReturnType<typeof rig>>,
  count: number,
  spacing: number,
  speedOf: (i: number) => number,
): Promise<{ transit: number; exitSpeed: number; entrySpeed: number }[]> {
  const heading = ENTRY.heading;
  const dir = { x: Math.cos(heading), y: 0, z: Math.sin(heading) };
  const free = PARKED.map((_, i) => i);
  const onTrack = new Map<number, Trial>();
  const results: { transit: number; exitSpeed: number; entrySpeed: number }[] = [];
  let fed = 0;
  let seen = 0;
  const parking: number[] = [];
  const body = (id: number) => (h.marbles()[id] as MarbleHandle).body;
  h.rt.sim.afterStep.on(() => {
    const t = h.machine.stats().time;
    // Second hop of a marble's return: from beside the exit to its parking place. Doing it in two hops keeps the jump from
    // crossing the exit port's plane near the port, which the machine would count as a marble rolling back.
    for (const id of parking.splice(0)) body(id).setTranslation(PARKED[id] as Vec3Like, true);
    const passes = h.machine.passes().filter((p) => p.stage === "M14");
    for (; seen < passes.length; seen++) {
      const p = passes[seen] as (typeof passes)[number];
      const trial = onTrack.get(p.marble);
      if (trial === undefined) continue;
      results.push({ transit: p.time - trial.start, exitSpeed: p.speed, entrySpeed: trial.speed });
      onTrack.delete(p.marble);
      const here = body(p.marble).translation();
      body(p.marble).setTranslation({ x: (PARKED[p.marble] as Vec3Like).x, y: (PARKED[p.marble] as Vec3Like).y, z: here.z }, true);
      parking.push(p.marble);
      body(p.marble).setLinvel({ x: 0, y: 0, z: 0 }, true);
      body(p.marble).setAngvel({ x: 0, y: 0, z: 0 }, true);
      free.push(p.marble);
    }
    if (fed < count && t >= fed * spacing && free.length > 0) {
      const id = free.shift() as number;
      const speed = speedOf(fed);
      const b = body(id);
      b.setTranslation(ENTRY.position, true);
      b.setLinvel({ x: dir.x * speed, y: 0, z: dir.z * speed }, true);
      // Rolling: the spin that goes with the speed, so the marble does not slip on its way in.
      const w = speed / ROLL_RADIUS;
      b.setAngvel({ x: dir.z * w, y: 0, z: -dir.x * w }, true);
      onTrack.set(id, { marble: id, speed, start: t });
      fed++;
    }
  });
  h.rt.sim.run(count * spacing + 20);
  return results;
}

describe("M14 Wave track", () => {
  it("takes its ports, volumes and plate from the plan and is a valid stage", () => {
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(() => validateStages([stage])).not.toThrow();
  });

  it("lays a rail that is level at both ports, falls 0.6 m and rises over five crests", () => {
    const path = wavePath();
    const ys = path.map((p) => p.y);
    expect(path[0]).toMatchObject(ENTRY.position);
    expect(path.at(-1)).toMatchObject(EXIT.position);
    expect(Math.abs((ys[1] as number) - (ys[0] as number))).toBeLessThan(0.001);
    expect(Math.abs((ys.at(-2) as number) - (ys.at(-1) as number))).toBeLessThan(0.001);
    let crests = 0;
    for (let i = 1; i + 1 < ys.length; i++) {
      if ((ys[i] as number) > (ys[i - 1] as number) && (ys[i] as number) >= (ys[i + 1] as number)) crests++;
    }
    expect(crests).toBe(WAVES);
  });

  it("passes at least 50 marbles entering at any port speed, none lost or stuck, within the port speeds and the time budget", async () => {
    const h = await rig("?seed=14");
    const rng = h.rt.rng.stream("test-feed");
    // Spacing 2 s is the plan's worst case for M14; the speeds sweep the whole port range, the extremes first.
    const speeds = [PORT_SPEED.min, PORT_SPEED.max, ...Array.from({ length: 58 }, () => rng.range(PORT_SPEED.min, PORT_SPEED.max))];
    const results = await feed(h, speeds.length, layout.arrival.spacing, (i) => speeds[i] as number);
    expect(results.length).toBe(speeds.length);
    const stats = h.machine.stats();
    expect(stats.passCounts["M14"]).toBeGreaterThanOrEqual(50);
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations.filter((p) => p.stage === "M14")).toEqual([]);
    expect(h.rt.registry.isOperating("M14")).toBe(true);
    for (const r of results) {
      expect(r.exitSpeed, `exit speed for entry ${r.entrySpeed}`).toBeGreaterThanOrEqual(PORT_SPEED.min);
      expect(r.exitSpeed, `exit speed for entry ${r.entrySpeed}`).toBeLessThanOrEqual(PORT_SPEED.max);
      expect(r.transit, `transit for entry ${r.entrySpeed}`).toBeLessThanOrEqual(layout.worstCase);
    }
    const mean = results.reduce((a, r) => a + r.transit, 0) / results.length;
    expect(mean).toBeLessThanOrEqual(layout.budget);
  });

  it("holds no more than its capacity at once and is deterministic for a seed", async () => {
    const run = async () => {
      const h = await rig("?seed=3");
      let most = 0;
      h.rt.sim.afterStep.on(() => {
        most = Math.max(most, h.machine.marbles().filter((m) => m.stage === "M14").length);
      });
      await feed(h, 12, layout.arrival.spacing, (i) => 0.3 + 0.05 * i);
      return { most, state: JSON.stringify([h.machine.stats().passCounts, h.machine.marbles().map((m) => m.position)]) };
    };
    const a = await run();
    expect(a.most).toBeLessThanOrEqual(layout.capacity);
    expect(a.state).toBe((await run()).state);
  });

  it("turns its governor with the marble, sounds while a marble runs and ticks at the exit", async () => {
    const audio = new NullBackend();
    const h = await rig("", audio);
    h.rt.audio.unlock();
    h.rt.audio.setListener(layout.exit.position);
    let spin = 0;
    h.rt.sim.afterStep.on(() => {
      spin = Math.max(spin, Number(h.rt.registry.metrics("M14")["governorSpin"] ?? 0));
    });
    await feed(h, 1, 1, () => PORT_SPEED.max);
    expect(spin).toBeGreaterThan(5);
    const kinds = audio.events.map((e) => e.type);
    expect(kinds).toContain("loopStart");
    expect(kinds).toContain("loopStop");
    expect(audio.events.some((e) => e.type === "impulse" && e.voice.preset === stage.sound.pass.preset)).toBe(true);
  });
});
