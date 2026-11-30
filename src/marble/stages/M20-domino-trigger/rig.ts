import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry } from "three";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import { SURFACE } from "../../constants";
import { guardsAlong } from "./plan";
import type { Port, StageDefinition, Vec3Like } from "../../types";

/**
 * Test support: M20 between a feeder and a collector, so that marbles arrive as the layout's worst case says and are
 * caught after the exit port. Only M20 is real. The feeder stands in for M30 (the only stage, with M13, that starts
 * with marbles) and the collector for M26 (a stage that may hold marbles at rest).
 */

const own = stageLayout("M20");
const EAST = 0;
const NORTH = -Math.PI / 2;
const MARGIN = 0.1;
const MAGAZINE = 11;
const SPACING = 0.06;
const PIN_RETRACT = 0.05;

const box = (a: Vec3Like, b: Vec3Like) => ({
  min: { x: Math.min(a.x, b.x) - MARGIN, y: Math.min(a.y, b.y) - MARGIN, z: Math.min(a.z, b.z) - MARGIN },
  max: { x: Math.max(a.x, b.x) + MARGIN, y: Math.max(a.y, b.y) + MARGIN, z: Math.max(a.z, b.z) + MARGIN },
});

export interface Feed {
  /** Seconds between one marble leaving the magazine and the next. */
  interval: number;
  /**
   * Slope of the feeder's ramp (drop per metre run). The marble at the front of the magazine, nearest the foot, falls the least and
   * arrives slowest; the one at the back arrives fastest. Together they span the port standard's range when the slope is 0.075.
   */
  slope: number;
}

/** How far the front marble stands from the foot of the ramp, and how far the ramp eases off above the foot (m). */
const FRONT = 0.12;
const EASE = 0.1;

/**
 * The feeder, as M30: a magazine of eleven marbles on a ramp, held by pins that let one go every `interval` seconds,
 * then a level run to M20's entry port.
 */
function feeder(feed: Feed): StageDefinition {
  const level = 0.5;
  const run = FRONT + (MAGAZINE - 1) * SPACING + 0.1;
  const footX = own.entry.position.x - level;
  const topX = footX - run;
  // A steady slope that eases to level at the foot, so that a marble is not thrown by a kink.
  const heightAt = (x: number): number => {
    const d = Math.max(0, footX - x);
    return own.entry.position.y + feed.slope * (d < EASE ? d ** 2 / (2 * EASE) : d - EASE / 2);
  };
  const at = (x: number): Vec3Like => ({ x, y: heightAt(x), z: own.entry.position.z });
  const top = at(topX);
  const samples = Math.round(run / 0.02);
  const path = [...Array.from({ length: samples + 1 }, (_, i) => at(topX + (i / samples) * run)), own.entry.position];
  const entry: Port = { position: top, heading: EAST };
  // Slot 0 is the back of the magazine, slot 10 the front.
  const slots = Array.from({ length: MAGAZINE }, (_, j) => at(footX - FRONT - (MAGAZINE - 1 - j) * SPACING));
  const volume = box(top, own.entry.position);
  return {
    id: "M30",
    entry,
    exit: own.entry,
    volumes: [volume],
    holdZones: [volume],
    initialMarbles: slots,
    plate: { position: { x: top.x, y: top.y + 0.5, z: top.z + 0.3 }, yaw: 0 },
    sound: { pass: { preset: "tick" } },
    create(ctx) {
      ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
      let pins: RAPIER.RigidBody[] = [];
      let time = 0;
      return {
        build(world) {
          addRail(ctx.rapier, world, path);
          // Walls on both sides keep a fast marble on the feeder, so that what is under test is M20, not the test's own rail.
          const walls = world.createRigidBody(ctx.rapier.RigidBodyDesc.fixed());
          for (const g of guardsAlong(path, 0, 0, path.length - 2)) {
            world.createCollider(
              ctx.rapier.ColliderDesc.cuboid(g.half.x, g.half.y, g.half.z)
                .setTranslation(g.centre.x, g.centre.y, g.centre.z)
                .setRotation(g.rotation)
                .setFriction(SURFACE.friction)
                .setRestitution(SURFACE.restitution),
              walls,
            );
          }
          pins = slots.map((s) => {
            const body = world.createRigidBody(
              ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(s.x + 0.0125 + 0.0035, s.y - 0.004, s.z),
            );
            world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.003, 0.02, 0.003).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
            return body;
          });
        },
        reset() {
          time = 0;
        },
        step(dt) {
          time += dt;
          // The marble nearest the exit goes first.
          pins.forEach((pin, j) => {
            if (time >= (MAGAZINE - 1 - j) * feed.interval + 0.5) {
              const s = slots[j] as Vec3Like;
              pin.setNextKinematicTranslation({ x: s.x + 0.0125 + 0.0035, y: s.y - 0.004 - PIN_RETRACT, z: s.z });
            }
          });
        },
      };
    },
  };
}

/** The collector, as M26: a level rail from M20's exit to a stop, where the marbles pile up. */
function collector(): StageDefinition {
  const start = own.exit.position;
  const end: Vec3Like = { x: start.x, y: start.y, z: start.z - 0.7 };
  const volume = box(start, end);
  return {
    id: "M26",
    entry: own.exit,
    exit: { position: { x: end.x, y: end.y, z: end.z + 0.1 }, heading: NORTH },
    volumes: [volume],
    holdZones: [volume],
    plate: { position: { x: end.x + 0.6, y: end.y + 0.5, z: end.z }, yaw: 0 },
    sound: { pass: { preset: "tick" } },
    create(ctx) {
      const path = [start, end];
      ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
      const walls = [
        { x: end.x, y: end.y + 0.05, z: end.z - 0.015, hx: 0.05, hy: 0.08, hz: 0.005 },
        { x: end.x - 0.045, y: end.y + 0.02, z: end.z + 0.2, hx: 0.005, hy: 0.05, hz: 0.2 },
        { x: end.x + 0.045, y: end.y + 0.02, z: end.z + 0.2, hx: 0.005, hy: 0.05, hz: 0.2 },
      ];
      for (const w of walls) {
        const mesh = ctx.rt.materials.mesh(new BoxGeometry(2 * w.hx, 2 * w.hy, 2 * w.hz), "steel");
        mesh.position.set(w.x, w.y, w.z);
        ctx.root.add(mesh);
      }
      return {
        build(world) {
          addRail(ctx.rapier, world, path);
          for (const w of walls) {
            const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.fixed().setTranslation(w.x, w.y, w.z));
            world.createCollider(ctx.rapier.ColliderDesc.cuboid(w.hx, w.hy, w.hz).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
          }
        },
        step: () => undefined,
      };
    },
  };
}

/** M20 with a feeder before it and a collector after it. */
export function rig(stage: StageDefinition, feed: Feed): StageDefinition[] {
  return [stage, collector(), feeder(feed)];
}
