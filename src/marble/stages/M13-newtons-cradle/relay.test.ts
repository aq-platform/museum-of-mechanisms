// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { Group } from "three";
import { createRuntime } from "../../../core/runtime";
import { loadRapier } from "../../rapier";
import { GRAVITY, PORT_TOLERANCE, WORLD } from "../../constants";
import { createMarbleBody } from "../../marble-body";
import { stageLayout } from "../../layout";
import { inBox } from "../../tracker";
import { stage } from "./index";
import { WAITING } from "./relay";
import * as texts from "../../../strings/M13";
import * as ui from "../../../strings/ui";

afterEach(() => vi.restoreAllMocks());

async function createBed() {
  const r = await loadRapier();
  const world = new r.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = 1 / 120;
  world.integrationParameters.lengthUnit = WORLD.lengthUnit;
  world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  const rt = createRuntime({ search: "?seed=13", stringModules: { "M13.ts": texts, "ui.ts": ui }, uiRoot: document.createElement("div") });
  const marbles: { id: number; born: number; body: ReturnType<typeof createMarbleBody> }[] = [];
  const root = new Group();
  const relay = stage.create({ rapier: r, rt, root, id: "M13", rng: rt.rng.stream("M13"), marbles: () => marbles.filter((m) => m.body.isValid()), passCount: () => 0, laps: () => 0 });
  relay.build(world);
  marbles.push({ id: 0, born: 0, body: createMarbleBody(r, world, WAITING) });
  return { r, world, rt, marbles, root, relay };
}

/** A headless inlet source and outlet collector; only the source creates/launches test marbles. */
it("relays 54 arrivals in the pinned burst pattern by contact, within budget, without loss or stalls", async () => {
  const started = performance.now();
  const plan = stageLayout("M13");
  expect(plan.arrival).toEqual({ pattern: "burst3", group: 3, spread: 1, spacing: 4 });
  const { r, world, rt, marbles, relay } = await createBed();
  const sounds = vi.spyOn(rt.audio, "impulse");
  const passed: number[] = [];
  let previousWaiting = 0;
  let maximumTransit = 0;
  let maximumOccupancy = 0;
  let activeSince = 0;
  let previousPhase = "ready";
  let previousArrival = -1;
  try {
    for (let i = 0; i < 10800; i++) {
      const time = i / 120;
      if (i % 480 <= 120 && i % 60 === 0 && marbles.length <= 54) {
        const body = createMarbleBody(r, world, stage.entry.position);
        const speed = [0.3, 0.8, 0.55][(marbles.length - 1) % 3];
        body.setLinvel({ x: -speed, y: 0, z: 0 }, true);
        marbles.push({ id: marbles.length, born: time, body });
      }
      relay.step(1 / 120);
      world.step();
      const metrics = relay.metrics!();
      if (previousArrival === -1 && metrics.arrivingMarble !== -1) activeSince = time;
      if (metrics.phase === "ready" && previousPhase === "return") expect(time - activeSince).toBeLessThanOrEqual(plan.budget);
      previousPhase = String(metrics.phase);
      previousArrival = Number(metrics.arrivingMarble);
      if (metrics.waitingMarble !== previousWaiting) {
        previousWaiting = Number(metrics.waitingMarble);
        const seated = marbles[previousWaiting].body.translation();
        expect(Math.hypot(seated.x - WAITING.x, seated.y - WAITING.y, seated.z - WAITING.z), `seat ${previousWaiting}`).toBeLessThan(0.018);
      }
      for (const marble of marbles) {
        if (!marble.body.isValid()) continue;
        const p = marble.body.translation();
        if (p.z < stage.exit.position.z) {
          expect(Math.abs(p.x - stage.exit.position.x)).toBeLessThanOrEqual(PORT_TOLERANCE.lateral);
          expect(Math.abs(p.y - stage.exit.position.y)).toBeLessThanOrEqual(PORT_TOLERANCE.vertical);
          const v = marble.body.linvel();
          const speed = Math.hypot(v.x, v.z);
          expect(speed, `exit speed of ${marble.id}: ${JSON.stringify(metrics)} at ${JSON.stringify(p)}`).toBeGreaterThanOrEqual(0.3);
          expect(speed, `exit speed of ${marble.id}: ${JSON.stringify(metrics)} at ${JSON.stringify(p)}`).toBeLessThanOrEqual(0.8);
          maximumTransit = Math.max(maximumTransit, time - marble.born);
          passed.push(marble.id);
          world.removeRigidBody(marble.body);
        } else {
          expect(stage.volumes.some((v) => inBox(p, v)), `marble ${marble.id} at ${time}: ${JSON.stringify(p)}`).toBe(true);
        }
      }
      maximumOccupancy = Math.max(maximumOccupancy, marbles.filter((m) => m.body.isValid()).length);
    }
    // Each arrival replaces the waiting marble, so predecessors must leave in arrival order.
    expect(passed, JSON.stringify({ metrics: relay.metrics!(), maximumOccupancy, remaining: marbles.filter((m) => m.body.isValid()).map((m) => [m.id, m.body.translation()]) })).toEqual(Array.from({ length: 54 }, (_, i) => i));
    expect(relay.metrics!()).toMatchObject({ relays: 54, nearHits: 54, farHits: 54, waitingMarble: 54, phase: "ready" });
    expect(sounds).toHaveBeenCalledTimes(54);
    expect(sounds.mock.calls.every(([, patch]) => patch.preset === "clank")).toBe(true);
    expect(maximumTransit).toBeLessThanOrEqual(plan.worstCase);
    expect(maximumOccupancy).toBeLessThanOrEqual(plan.capacity);
    expect(performance.now() - started).toBeLessThan(30_000);
  } finally { world.free(); }
});

it("does not relay when the middle pendulum is blocked", async () => {
  const { r, world, marbles, relay } = await createBed();
  const body = createMarbleBody(r, world, stage.entry.position);
  body.setLinvel({ x: -0.55, y: 0, z: 0 }, true);
  marbles.push({ id: 1, born: 0, body });
  let blocked = false;
  world.forEachRigidBody((b) => {
    if (Math.abs(b.translation().x + 1.99) < 0.0001 && b.isDynamic()) {
      b.setBodyType(r.RigidBodyType.Fixed, true);
      blocked = true;
    }
  });
  try {
    expect(blocked).toBe(true);
    for (let i = 0; i < 480; i++) { relay.step(1 / 120); world.step(); }
    expect(relay.metrics!()).toMatchObject({ relays: 0, nearHits: 1, farHits: 0, waitingMarble: 0 });
    expect(marbles[0].body.translation().x).toBeCloseTo(WAITING.x, 2);
  } finally { world.free(); }
});
