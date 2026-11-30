// @vitest-environment happy-dom
import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { describe, expect, it } from "vitest";
import { fillerStage, fillerStrings } from "../../../../tests/fixtures/filler";
import { NullBackend } from "../../../audio/null-backend";
import * as strings from "../../../strings/M02";
import { FIXED_DT } from "../../../core/sim";
import { PORT_SPEED } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import type { Headless } from "../../harness";
import type { Box3, Port, StageDefinition, Vec3Like } from "../../types";
import { AXIS, CAGE, LAYOUT, OVERLAP, SPIRAL, TRACK } from "./geometry";
import { stage } from "./index";

/**
 * The rig. M02 sits between a feed (a filler for M30, which lets its eleven marbles go about 5 s apart) and a catch (a filler
 * for M03). 5 s is the closest the plan lets two marbles reach M02 (`arrival.spacing`). After a marble leaves M02 the rig parks
 * it, and once the magazine is empty puts it back at the start of the feed no sooner than 5 s after the last one, so that M02
 * sees the same arrival pattern for as long as the test runs. The rig also sets each marble's speed as it reaches the entry
 * port, cycling through the port range, as the previous stage would deliver it. It is the only thing that moves a marble by hand.
 */
const FEED: Port = { position: { x: LAYOUT.entry.position.x + 0.9, y: LAYOUT.entry.position.y, z: 0 }, heading: Math.PI };
const CATCH: Port = { position: { x: LAYOUT.exit.position.x, y: LAYOUT.exit.position.y, z: LAYOUT.exit.position.z + 1.2 }, heading: Math.PI / 2 };
const PARK: Vec3Like = { x: FEED.position.x - 0.1, y: FEED.position.y, z: 0.05 };
const SPACING = LAYOUT.arrival.spacing;
const MAGAZINE_EMPTY = 56;
const DT = FIXED_DT;
/** Marbles that are still on the rails closer than this to the exit port have not left M02. */
const AFTER_EXIT = 0.3;

// Custom filler ports do not relocate the layout's volumes or hold zones. This test-only magazine lives beside M02,
// rather than at the real M30 collector on the floor; include its parked marbles as well as the feed rail.
const FEED_VOLUME: Box3 = {
  min: { x: LAYOUT.entry.position.x - 0.1, y: FEED.position.y - 0.1, z: -0.1 },
  max: { x: FEED.position.x + 0.1, y: FEED.position.y + 0.1, z: 0.1 },
};

const stages = (): StageDefinition[] => [
  stage,
  fillerStage("M03", { entry: LAYOUT.exit, exit: CATCH }),
  {
    ...fillerStage("M30", { entry: FEED, exit: LAYOUT.entry }),
    volumes: [FEED_VOLUME],
    holdZones: [FEED_VOLUME],
  },
];
const stringModules = { ...fillerStrings(["M03", "M30"]), "../strings/M02.ts": strings };

interface Trip {
  readonly marble: number;
  /** Seconds from the marble reaching the entry port to its passing the exit port. */
  readonly transit: number;
  /** Turns about the axis of the helix. */
  readonly turns: number;
  /** The farthest the marble's centre strayed from the centre line of the rail (m). */
  readonly stray: number;
  readonly speedIn: number;
}

// Cache segment vectors: the containment check runs at every 120 Hz physics step.
const segments = TRACK.slice(1).map((b, i) => {
  const a = TRACK[i] as Vec3Like;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return { a, dx, dy, dz, lengthSquared: dx * dx + dy * dy + dz * dz };
});

/** How far a point is from the nearest part of the track (m). */
function distanceToTrack(p: Vec3Like): number {
  let best = Infinity;
  for (const { a, dx, dy, dz, lengthSquared } of segments) {
    const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / lengthSquared));
    const ex = a.x + u * dx - p.x;
    const ey = a.y + u * dy - p.y;
    const ez = a.z + u * dz - p.z;
    best = Math.min(best, ex * ex + ey * ey + ez * ez);
  }
  return Math.sqrt(best);
}

const inside = (p: Vec3Like, box: Box3): boolean =>
  p.x >= box.min.x && p.x <= box.max.x && p.y >= box.min.y && p.y <= box.max.y && p.z >= box.min.z && p.z <= box.max.z;

/** Runs the rig for `seconds` of machine time and reports every marble's trip through M02. */
function run(h: Headless, seconds: number, entrySpeeds: readonly number[]): Trip[] {
  const marbles: RAPIER.RigidBody[] = [];
  h.machine.physics.bodies.forEach((b) => {
    if (b.isDynamic()) marbles.push(b);
  });
  const parked: number[] = [];
  const open = new Map<number, { enter: number; last: number; angle: number; stray: number; speedIn: number; transit?: number }>();
  const trips: Trip[] = [];
  const entry = LAYOUT.entry.position;
  const exit = LAYOUT.exit.position;
  let lastInjection = -Infinity;
  let entries = 0;

  for (let now = DT; now <= seconds; now += DT) {
    h.rt.sim.run(DT);
    marbles.forEach((body, id) => {
      if (!body.isEnabled()) return;
      const p = body.translation();
      let trip = open.get(id);
      if (trip === undefined) {
        if (p.x > entry.x || p.x < entry.x - 0.25 || p.y < entry.y - 0.2 || Math.abs(p.z) > 0.1) return;
        const wanted = entrySpeeds[entries++ % entrySpeeds.length] as number;
        body.setLinvel({ x: -wanted, y: 0, z: 0 }, true);
        trip = { enter: now, last: Math.atan2(p.z - AXIS.z, p.x - AXIS.x), angle: 0, stray: 0, speedIn: wanted };
        open.set(id, trip);
      }
      const a = Math.atan2(p.z - AXIS.z, p.x - AXIS.x);
      let turn = a - trip.last;
      if (turn > Math.PI) turn -= 2 * Math.PI;
      if (turn < -Math.PI) turn += 2 * Math.PI;
      if (Math.abs(Math.hypot(p.x - AXIS.x, p.z - AXIS.z) - SPIRAL.radius) < 0.01) trip.angle += turn;
      trip.last = a;
      if (p.z <= exit.z + OVERLAP) trip.stray = Math.max(trip.stray, distanceToTrack(p));
      // Time the crossing at M02's port, before the catch track.
      if (p.z >= exit.z && p.y < exit.y + 0.05 && trip.transit === undefined) trip.transit = now - trip.enter;
      if (p.z > exit.z + AFTER_EXIT) {
        trips.push({ marble: id, transit: trip.transit as number, turns: Math.abs(trip.angle) / (2 * Math.PI), stray: trip.stray, speedIn: trip.speedIn });
        open.delete(id);
        body.setTranslation(PARK, true);
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        body.setEnabled(false);
        parked.push(id);
      }
    });
    if (now > MAGAZINE_EMPTY && parked.length > 0 && now - lastInjection >= SPACING) {
      const body = marbles[parked.shift() as number] as RAPIER.RigidBody;
      body.setEnabled(true);
      body.setTranslation({ x: FEED.position.x - 0.05, y: FEED.position.y + 0.001, z: 0 }, true);
      lastInjection = now;
    }
  }
  return trips;
}

describe("M02 spiral descent: the rails", () => {
  /** The rail from the entry port to the exit port, without the lengths that overlap the neighbours' rails. */
  const between = TRACK.slice(1, TRACK.length - 1);

  it("run from the entry port to the exit port, level at both, inside the stage volumes", () => {
    expect(between[0]).toMatchObject({ x: LAYOUT.entry.position.x, y: LAYOUT.entry.position.y, z: LAYOUT.entry.position.z });
    const last = between[between.length - 1] as Vec3Like;
    expect(last.x).toBeCloseTo(LAYOUT.exit.position.x, 9);
    expect(last.y).toBeCloseTo(LAYOUT.exit.position.y, 6);
    expect(last.z).toBeCloseTo(LAYOUT.exit.position.z, 9);
    // Level at each port, and on past it for the overlap with the neighbour's rail.
    expect(TRACK[0]).toMatchObject({ x: LAYOUT.entry.position.x + OVERLAP, y: LAYOUT.entry.position.y });
    expect(TRACK[TRACK.length - 1]).toMatchObject({ x: LAYOUT.exit.position.x, y: LAYOUT.exit.position.y, z: LAYOUT.exit.position.z + OVERLAP });
    for (const p of between) {
      expect(LAYOUT.volumes.some((v) => inside(p, v)), `(${p.x}, ${p.y}, ${p.z}) is outside the volumes`).toBe(true);
    }
    for (let i = 1; i < TRACK.length; i++) {
      expect((TRACK[i] as Vec3Like).y).toBeLessThanOrEqual((TRACK[i - 1] as Vec3Like).y + 1e-9);
    }
  });

  it("make three and three quarter turns round the axis, falling the whole drop, under a cage that ends at the exit", () => {
    const radius = SPIRAL.radius;
    const onHelix = (p: Vec3Like): boolean => Math.abs(Math.hypot(p.x - AXIS.x, p.z - AXIS.z) - radius) < 1e-6;
    let angle = 0;
    for (let i = 1; i < TRACK.length; i++) {
      const a = TRACK[i - 1] as Vec3Like;
      const b = TRACK[i] as Vec3Like;
      if (!onHelix(a) || !onHelix(b)) continue;
      let d = Math.atan2(b.z - AXIS.z, b.x - AXIS.x) - Math.atan2(a.z - AXIS.z, a.x - AXIS.x);
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      angle += d;
    }
    expect(angle / (2 * Math.PI)).toBeCloseTo(3.75, 2);
    expect(between[0]?.y).toBeCloseTo((LAYOUT.entry.position.y), 9);
    expect((CAGE[CAGE.length - 1] as Vec3Like).z).toBeCloseTo(LAYOUT.exit.position.z, 6);
    expect(CAGE.length).toBeGreaterThan(100);
  });
});

describe("M02 spiral descent: marbles", () => {
  it("passes at least 50 marbles, none lost or stuck, within its time budget, at the worst arrival the plan allows", async () => {
    const h = await createHeadlessMachine({ stages: stages(), strings: stringModules, search: "?seed=2" });
    const entrySpeeds = [0.55, PORT_SPEED.min, PORT_SPEED.max];
    const trips = run(h, 262, entrySpeeds);
    const stats = h.machine.stats();

    expect(stats.passCounts["M02"]).toBeGreaterThanOrEqual(50);
    expect(trips.length).toBeGreaterThanOrEqual(50);
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    // Every pass at the exit port is inside the port range.
    expect(stats.portViolations).toEqual([]);
    expect(h.rt.registry.isOperating("M02")).toBe(true);

    // The pass condition: three full turns of the helix, never leaving the rail.
    for (const t of trips) {
      expect(t.turns, `marble ${t.marble} turned ${t.turns} times`).toBeGreaterThanOrEqual(3);
      expect(t.stray, `marble ${t.marble} strayed ${t.stray} m`).toBeLessThan(0.01);
      expect(t.transit, `marble ${t.marble} took ${t.transit} s`).toBeLessThanOrEqual(LAYOUT.budget);
    }
    expect(new Set(trips.map((t) => t.speedIn)).size).toBe(entrySpeeds.length);
  }, 30000);

  it("sounds when a marble passes and while marbles roll, and is silent when paused", async () => {
    const backend = new NullBackend();
    const h = await createHeadlessMachine({ stages: stages(), strings: stringModules, audioBackend: backend });
    const mechanism = h.rt.registry.list().find((m) => m.id === "M02");
    expect(mechanism).toBeDefined();
    const sync = (): void => {
      mechanism?.sync?.();
    };
    let rolling = 0;
    for (let t = 0; t < 22; t += DT) {
      h.rt.sim.run(DT);
      sync();
      rolling = Math.max(rolling, Number(h.rt.registry.metrics("M02")["marblesInside"]));
    }
    expect(rolling).toBeGreaterThanOrEqual(1);
    expect(h.machine.stats().passCounts["M02"]).toBeGreaterThanOrEqual(1);
    expect(backend.events.some((e) => e.type === "impulse" && e.voice.preset === "chime")).toBe(true);
    const loops = backend.events.filter((e) => e.type === "loopStart");
    expect(loops.length).toBeGreaterThanOrEqual(1);
    expect(loops.every((e) => e.type === "loopStart" && e.preset === "roll")).toBe(true);

    h.rt.registry.setPaused("M02", true);
    sync();
    const last = backend.events[backend.events.length - 1];
    expect(last).toMatchObject({ type: "loopUpdate", params: { gain: 0 } });
  }, 30000);

  it("reports its marbles and the speed of the fastest", async () => {
    const h = await createHeadlessMachine({ stages: stages(), strings: stringModules });
    let seen = 0;
    let seenFeed = false;
    for (let t = 0; t < 12; t += DT) {
      let count = 0;
      let fastest = 0;
      h.machine.physics.bodies.forEach((body) => {
        if (!body.isDynamic() || !LAYOUT.volumes.some((box) => inside(body.translation(), box))) return;
        if (inside(body.translation(), LAYOUT.volumes[1] as Box3)) seenFeed = true;
        count++;
        const v = body.linvel();
        fastest = Math.max(fastest, Math.hypot(v.x, v.y, v.z));
      });
      // Stage metrics read the bodies before this step advances the physics world.
      h.rt.sim.run(DT);
      const m = h.rt.registry.metrics("M02");
      expect(m["marblesInside"]).toBe(count);
      expect(m["fastestSpeed"]).toBeCloseTo(fastest, 10);
      seen = Math.max(seen, fastest);
    }
    expect(seen).toBeGreaterThan(PORT_SPEED.min);
    expect(seenFeed).toBe(true);
  }, 30000);
});
