// @vitest-environment happy-dom
import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { Mesh } from "three";
import { describe, expect, it } from "vitest";
import { STAGES } from "../../../catalog";
import { MACHINE } from "../../../layout";
import { createHeadlessMachine } from "../../harness";
import type { Headless } from "../../harness";
import { stageLayout } from "../../layout";
import { inBox } from "../../tracker";
import type { StageDefinition, StageInstance, Vec3Like } from "../../types";
import { MARBLE } from "../../constants";
import { addRail, railMesh } from "../../rail";
import { validateStages } from "../../validate";
import { fillerCircuit, fillerStrings } from "../../../../tests/fixtures/filler";
import { stage } from "./index";
import * as m26 from "../../../strings/M26";

const strings = import.meta.glob("../../../strings/*.ts", { eager: true });
const layout = stageLayout("M26");
const words = (text: string): number => text.split(/\s+/).filter((w) => w.length > 0).length;

/** The layout's worst-case arrival at M26: one marble at a time, never closer than 2 s. */
const SPACING = layout.arrival.spacing;
const FIRST_RELEASE = 0.5;
const PITCH = 0.06;
const SLOPE = 0.04;

/**
 * Stands in for the rest of the machine, as the M30 magazine does: eleven marbles wait behind pins on a rail that falls
 * towards the entry port of M26, and a pin lifts every `SPACING` seconds to let one go. Beyond the exit port a catch
 * rail ends in a stop, so that a marble that has passed M26 is not lost. Test code only.
 */
function dispenser(): StageDefinition {
  const entry = stage.entry;
  const exit = stage.exit;
  const slot = (j: number): Vec3Like => ({ x: 0.4 + j * PITCH, y: entry.position.y + SLOPE * (entry.position.x - 0.4 - j * PITCH), z: entry.position.z });
  const slots = Array.from({ length: 11 }, (_, j) => slot(j));
  const approach = [{ x: 0.3, y: entry.position.y + SLOPE * (entry.position.x - 0.3), z: entry.position.z }, entry.position];
  const catchRail = [exit.position, { x: exit.position.x, y: exit.position.y - 0.02, z: exit.position.z + 0.8 }];
  const box = { min: { x: 0.15, y: 5.5, z: -2.15 }, max: { x: 1.6, y: 6.0, z: -1.8 } };
  const catchBox = { min: { x: 1.85, y: 4.2, z: -1.6 }, max: { x: 2.1, y: 4.7, z: -0.55 } };
  const pinOf = (p: Vec3Like): Vec3Like => ({ x: p.x + MARBLE.radius + 0.0035, y: p.y - 0.004, z: p.z });

  return {
    id: "M30",
    entry: exit,
    exit: entry,
    volumes: [box, catchBox],
    holdZones: [box, catchBox],
    initialMarbles: slots,
    plate: { position: { x: 1, y: 6.2, z: -2.4 }, yaw: Math.PI },
    sound: { pass: { preset: "tick" } },
    create(ctx): StageInstance {
      ctx.root.add(railMesh(approach, ctx.rt.materials.get("steel")));
      ctx.root.add(railMesh(catchRail, ctx.rt.materials.get("steel")));
      let pins: RAPIER.RigidBody[] = [];
      let clock = 0;
      return {
        build(world) {
          addRail(ctx.rapier, world, approach);
          // The catch rail is as slippery as M26's own, so that the speed at the exit port is M26's, not the next rail's friction at work.
          const catching = addRail(ctx.rapier, world, catchRail);
          for (let k = 0; k < catching.numColliders(); k++) {
            const collider = catching.collider(k);
            collider.setFriction(0);
            collider.setFrictionCombineRule(ctx.rapier.CoefficientCombineRule.Min);
          }
          const stop = world.createRigidBody(ctx.rapier.RigidBodyDesc.fixed());
          // Rods either side of the catch rail keep a marble that leaves M26 spinning on it, as the next stage's guides would.
          const end = catchRail[1] as Vec3Like;
          for (const side of [-1, 1]) {
            world.createCollider(
              ctx.rapier.ColliderDesc.capsule((end.z - exit.position.z) / 2, 0.003)
                .setTranslation(exit.position.x + side * 0.0175, exit.position.y, (exit.position.z + end.z) / 2)
                .setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }),
              stop,
            );
          }
          world.createCollider(
            ctx.rapier.ColliderDesc.cuboid(0.03, 0.03, 0.01).setTranslation(catchRail[1]?.x ?? 0, (catchRail[1]?.y ?? 0) + 0.01, (catchRail[1]?.z ?? 0) + 0.03),
            stop,
          );
          pins = slots.map((p) => {
            const q = pinOf(p);
            const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(q.x, q.y, q.z));
            world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.003, 0.02, 0.003), body);
            return body;
          });
        },
        reset() {
          clock = 0;
        },
        step(dt) {
          clock += dt;
          // The marble nearest the entry goes first.
          for (let k = 0; k < slots.length; k++) {
            const release = FIRST_RELEASE + k * SPACING;
            if (clock >= release && clock < release + dt * 1.5) {
              const q = pinOf(slots[slots.length - 1 - k] as Vec3Like);
              pins[slots.length - 1 - k]?.setNextKinematicTranslation({ x: q.x, y: q.y - 0.05, z: q.z });
            }
          }
        },
      };
    },
  };
}

async function machine(search = "?seed=26"): Promise<Headless> {
  return createHeadlessMachine({
    stages: [stage, dispenser()],
    strings: { ...strings, ...fillerStrings(["M30"]), "../strings/M26.ts": m26 },
    search,
  });
}

describe("M26 Brachistochrone race", () => {
  it("lies on the machine plan: ports, volume and hold zone, inside the machine cylinder (R30)", () => {
    expect(stage.id).toBe("M26");
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(stage.holdZones).toEqual(layout.holdZones);
    for (const v of stage.volumes) {
      for (const x of [v.min.x, v.max.x]) for (const z of [v.min.z, v.max.z]) expect(Math.hypot(x - MACHINE.x, z - MACHINE.z)).toBeLessThanOrEqual(MACHINE.radius);
    }
    expect(stage.initialMarbles).toBeUndefined();
    expect(() => {
      validateStages(fillerCircuit([stage]));
    }).not.toThrow();
  });

  it("has a placard of 40-80 words, a name and a summary in English and Spanish (R01, R14)", () => {
    for (const table of [m26.en, m26.es]) {
      expect(words(table.placard)).toBeGreaterThanOrEqual(40);
      expect(words(table.placard)).toBeLessThanOrEqual(80);
      expect(table.name.length).toBeGreaterThan(0);
      expect(table.summary.length).toBeGreaterThan(0);
    }
    expect(Object.keys(m26.en).sort()).toEqual(Object.keys(m26.es).sort());
    expect(STAGES.find((s) => s.id === "M26")?.name).toBe(m26.en.name);
  });

  it("builds every part out of the museum's materials, casting shadows (R16, R17)", async () => {
    const h = await machine();
    const root = h.rt.scene.getObjectByName("M26");
    expect(root).toBeDefined();
    const meshes: Mesh[] = [];
    root?.traverse((o) => {
      if ((o as Mesh).isMesh) meshes.push(o as Mesh);
    });
    expect(meshes.length).toBeGreaterThan(5);
    const names = new Set(meshes.map((m) => (m.material as { name: string }).name));
    expect(names.has("steel")).toBe(true);
    expect(names.has("brass")).toBe(true);
    expect(names.has("wood")).toBe(true);
    for (const m of meshes) expect(m.castShadow, `${m.geometry.type} casts a shadow`).toBe(true);
  });

  it("sounds: the pass chime at the exit, and the gate and the winner's bell as they happen (R07)", async () => {
    expect(stage.sound.pass.preset).toBe("chime");
    const h = await machine();
    const heard: string[] = [];
    const impulse = h.rt.audio.impulse.bind(h.rt.audio);
    h.rt.audio.impulse = (position, options) => {
      heard.push(options.preset);
      impulse(position, options);
    };
    h.rt.sim.run(30);
    expect(heard).toContain("clank");
    expect(heard).toContain("bell");
    expect(heard).toContain("chime");
  });

  it("holds a lone marble until a second arrives, then races the pair: the cycloid wins and the winner is displayed", async () => {
    const h = await machine();
    let first = 0;
    // Run until the first pair has been released.
    for (let t = 0; t < 60 && (h.rt.registry.metrics("M26")["pairsRaced"] as number) === 0; t += 0.25) {
      h.rt.sim.run(0.25);
      first = t;
    }
    expect(first).toBeLessThan(60);
    h.rt.sim.run(2);
    const m = h.rt.registry.metrics("M26");
    expect(m["pairsRaced"]).toBe(1);
    expect(m["winner"]).toBe("cycloid");
    expect(m["cycloidTime"] as number).toBeLessThan(m["straightTime"] as number);
    expect(m["cycloidTime"] as number).toBeGreaterThan(0.3);
    h.rt.sim.sync(() => true);
    const cycloidPennant = h.rt.scene.getObjectByName("cycloid winner pennant");
    const straightPennant = h.rt.scene.getObjectByName("straight winner pennant");
    expect(cycloidPennant).toBeDefined();
    expect(straightPennant).toBeDefined();
    expect(cycloidPennant?.position.y).toBeCloseTo(layout.exit.position.y + 0.3);
    expect(straightPennant?.position.y).toBeCloseTo(layout.exit.position.y + 0.1);
  });

  it("passes at least 50 marbles under the worst-case arrival, none lost or stuck, the cycloid winning every race, within the budget", async () => {
    const started = performance.now();
    const h = await machine();
    let passes = 0;
    let pairs = 0;
    let cycloidWins = 0;
    const transit: number[] = [];
    // Drain all eleven marbles, including the unpaired last arrival, before resetting each batch.
    for (let batch = 0; batch < 8 && passes < 50; batch++) {
      const supplied = h.machine.marbles().length;
      for (let t = 0; t < 60 && h.machine.passCount("M26") < supplied; t++) h.rt.sim.run(1);
      expect(h.machine.passCount("M26"), `batch ${batch}: every supplied marble exits`).toBe(supplied);
      const stats = h.machine.stats();
      expect(stats.lost, `batch ${batch}: lost`).toEqual([]);
      expect(stats.stuckEvents, `batch ${batch}: stuck`).toEqual([]);
      expect(stats.portViolations.filter((p) => p.stage === "M26"), `batch ${batch}: port speeds`).toEqual([]);
      expect(h.rt.registry.isOperating("M26")).toBe(true);
      passes += h.machine.passCount("M26");
      const metrics = h.rt.registry.metrics("M26");
      pairs += metrics["pairsRaced"] as number;
      cycloidWins += metrics["cycloidWins"] as number;

      // A marble's time in the stage: from crossing the entry port (the exit of the dispenser) to its own exit.
      const entered = new Map<number, number>();
      for (const e of h.machine.passes()) {
        if (e.stage === "M30") entered.set(e.marble, e.time);
        if (e.stage === "M26" && entered.has(e.marble)) transit.push(e.time - (entered.get(e.marble) as number));
      }
      const exited = h.machine.passes().filter((e) => e.stage === "M26").map((e) => e.marble);
      expect(new Set(exited).size, `batch ${batch}: distinct marbles exit`).toBe(supplied);
      h.rt.resetAll();
    }
    expect(passes).toBeGreaterThanOrEqual(50);
    expect(pairs).toBeGreaterThanOrEqual(20);
    // The pass condition: the cycloid beats the straight ramp in every race.
    expect(cycloidWins).toBe(pairs);
    expect(transit.length).toBeGreaterThanOrEqual(50);
    expect(Math.max(...transit)).toBeLessThanOrEqual(layout.worstCase);
    expect(Math.min(...transit)).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(30_000);
  });

  it("races the same way again after Reset all (R22)", async () => {
    const h = await machine();
    h.rt.sim.run(40);
    const before = h.machine.stats().passCounts["M26"] as number;
    expect(before).toBeGreaterThan(0);
    h.rt.resetAll();
    expect(h.rt.registry.metrics("M26")["pairsRaced"]).toBe(0);
    h.rt.sim.run(40);
    expect(h.machine.stats().passCounts["M26"]).toBe(before);
    expect(h.machine.stats().lost).toEqual([]);
  });

  it("also clears the unpaired final marble within the worst-case transit budget", async () => {
    const h = await machine();
    h.rt.sim.run(55);
    expect(h.machine.passCount("M26")).toBe(11);
    const entered = new Map<number, number>();
    for (const event of h.machine.passes()) {
      if (event.stage === "M30") entered.set(event.marble, event.time);
      if (event.stage === "M26") {
        expect(entered.has(event.marble)).toBe(true);
        expect(event.time - (entered.get(event.marble) as number)).toBeLessThanOrEqual(layout.worstCase);
      }
    }
    expect(h.machine.stats().lost).toEqual([]);
    expect(h.machine.stats().stuckEvents).toEqual([]);
  });

  it("keeps every marble inside the stage's volume", async () => {
    const h = await machine();
    h.rt.sim.run(60);
    for (const marble of h.machine.marbles()) {
      if (marble.stage === "M26") expect(stage.volumes.some((v) => inBox(marble.position, v))).toBe(true);
    }
  });
});
