import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { MARBLE } from "../../constants";
import { addRail, railMesh } from "../../rail";
import type { Box3, Port, StageDefinition, StageInstance, Vec3Like } from "../../types";
import { stage } from "./index";

/**
 * Test-only rig around the real M07: a feeder in the place of M30 that holds eleven marbles on the rail above the entry port and
 * lets one go every `interval` seconds, and a collector in the place of M09 that catches what leaves the exit port. Standing
 * in for the rest of the machine, they give M07 the arrival pattern its layout records. Never part of the museum.
 */

const PIN_RETRACT = 0.05;
const SPACING = 0.06;
const FIRST_RELEASE = 0.5;

const box = (a: Vec3Like, b: Vec3Like, margin: number): Box3 => ({
  min: { x: Math.min(a.x, b.x) - margin, y: Math.min(a.y, b.y) - margin, z: Math.min(a.z, b.z) - margin },
  max: { x: Math.max(a.x, b.x) + margin, y: Math.max(a.y, b.y) + margin, z: Math.max(a.z, b.z) + margin },
});

const SOUTH = Math.PI / 2;
const NORTH = -Math.PI / 2;

/**
 * The feeder: eleven marbles on a rail that ends at M07's entry port, one released every `interval` seconds. The rail falls `drop`
 * metres to the last 30 cm, which are level, so `drop` sets the speed the marbles reach the entry port at.
 */
export function feeder(interval: number, drop: number): StageDefinition {
  const { entry } = stage;
  const top: Vec3Like = { x: entry.position.x, y: entry.position.y + drop, z: entry.position.z - 1.6 };
  const knee: Vec3Like = { x: entry.position.x, y: entry.position.y, z: entry.position.z - 0.3 };
  const path = [top, knee, entry.position];
  const slots = Array.from({ length: 11 }, (_, j) => {
    const z = top.z + 0.1 + j * SPACING;
    const y = top.y + ((knee.y - top.y) * (z - top.z)) / (knee.z - top.z);
    return { marble: { x: top.x, y, z }, pin: { x: top.x, y: y - 0.004, z: z + MARBLE.radius + 0.0035 } };
  });
  const volume = box(top, entry.position, 0.1);
  return {
    id: "M30",
    entry: { position: top, heading: SOUTH },
    exit: entry,
    volumes: [volume],
    holdZones: [volume],
    initialMarbles: slots.map((s) => s.marble),
    plate: { position: { x: 1.5, y: 6.9, z: -0.8 }, yaw: Math.PI / 2 },
    sound: { pass: { preset: "tick" } },
    create(ctx): StageInstance {
      ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
      const pins: RAPIER.RigidBody[] = [];
      let time = 0;
      return {
        build(world) {
          addRail(ctx.rapier, world, path);
          pins.length = 0;
          for (const s of slots) {
            const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(s.pin.x, s.pin.y, s.pin.z));
            world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.003, 0.02, 0.003), body);
            pins.push(body);
          }
        },
        reset() {
          time = 0;
        },
        step(dt) {
          time += dt;
          slots.forEach((s, j) => {
            const release = FIRST_RELEASE + (slots.length - 1 - j) * interval;
            if (time >= release && time < release + dt * 1.5) pins[j]?.setNextKinematicTranslation({ x: s.pin.x, y: s.pin.y - PIN_RETRACT, z: s.pin.z });
          });
        },
      };
    },
  };
}

/** The collector: a short downhill rail from M07's exit port, between two walls and a stop, where the marbles pile up. */
export function collector(): StageDefinition {
  const { exit } = stage;
  const end: Vec3Like = { x: exit.position.x, y: exit.position.y - 0.02, z: exit.position.z - 1.2 };
  const path = [exit.position, end];
  const volume = box(exit.position, end, 0.15);
  const port: Port = { position: end, heading: NORTH };
  const pen: { x: number; z: number; sx: number; sz: number }[] = [
    { x: end.x - 0.04, z: (exit.position.z + end.z) / 2, sx: 0.004, sz: 0.6 },
    { x: end.x + 0.04, z: (exit.position.z + end.z) / 2, sx: 0.004, sz: 0.6 },
    { x: end.x, z: end.z + 0.02, sx: 0.04, sz: 0.01 },
  ];
  return {
    id: "M09",
    entry: exit,
    exit: port,
    volumes: [volume],
    holdZones: [volume],
    plate: { position: { x: 3.3, y: 6.2, z: -1 }, yaw: Math.PI / 2 },
    sound: { pass: { preset: "tick" } },
    create(ctx): StageInstance {
      ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
      return {
        build(world) {
          addRail(ctx.rapier, world, path);
          for (const p of pen) {
            const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.fixed().setTranslation(p.x, end.y, p.z));
            world.createCollider(ctx.rapier.ColliderDesc.cuboid(p.sx, 0.06, p.sz), body);
          }
        },
        step() {},
      };
    },
  };
}

/** The real M07 between its feeder and collector. */
export function rig(interval: number, drop: number): StageDefinition[] {
  return [stage, collector(), feeder(interval, drop)];
}
