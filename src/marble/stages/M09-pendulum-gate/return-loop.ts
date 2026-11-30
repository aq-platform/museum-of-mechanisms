import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { Vector3 } from "three";
import { GRAVITY, MARBLE, MARBLE_MASS } from "../../constants";
import { addRail, railMesh } from "../../rail";
import { inBox } from "../../tracker";
import type { Box3, StageDefinition, StageInstance, Vec3Like } from "../../types";
import { stage as gate } from "./index";

/**
 * Test support, never part of the museum: a return rail that carries marbles from the exit of M09 round to its entry,
 * standing in for the other twenty-nine stages. It is registered as M30 so that it may hold the eleven marbles, which it
 * releases `interval` seconds apart. Like the test fillers, a cruise controller keeps marbles moving along it.
 */

const TUBE = 0.05;
const CRUISE_GAIN = 6;
const CRUISE_MAX_ACCEL = 0.6;
const MARBLES = 11;
const SPACING = 0.06;
const BEND = 0.8;

export interface Loop {
  readonly definition: StageDefinition;
}

/** The return rail: south from the exit, west, north past the gate, east, then south into the entry. */
function returnPath(): Vec3Like[] {
  const exit = gate.exit.position;
  const entry = gate.entry.position;
  const west = 0.2;
  const south = exit.z + 0.9 + BEND;
  const north = -1.2 - BEND;
  const pts: { x: number; z: number }[] = [];
  const line = (x0: number, z0: number, x1: number, z1: number): void => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.25));
    for (let i = 0; i <= n; i++) pts.push({ x: x0 + ((x1 - x0) * i) / n, z: z0 + ((z1 - z0) * i) / n });
  };
  const arc = (cx: number, cz: number, from: number, to: number): void => {
    const n = Math.ceil(Math.abs(to - from) / 0.1);
    for (let i = 1; i <= n; i++) {
      const a = from + ((to - from) * i) / n;
      pts.push({ x: cx + BEND * Math.cos(a), z: cz + BEND * Math.sin(a) });
    }
  };
  line(exit.x, exit.z, exit.x, south - BEND);
  arc(exit.x - BEND, south - BEND, 0, Math.PI / 2);
  line(exit.x - BEND, south, west + BEND, south);
  arc(west + BEND, south - BEND, Math.PI / 2, Math.PI);
  line(west, south - BEND, west, north + BEND);
  arc(west + BEND, north + BEND, Math.PI, 1.5 * Math.PI);
  line(west + BEND, north, entry.x - BEND, north);
  arc(entry.x - BEND, north + BEND, 1.5 * Math.PI, 2 * Math.PI);
  line(entry.x, north + BEND, entry.x, entry.z);
  // A steady climb from the height of the exit to the height of the entry.
  const lengths = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as { x: number; z: number };
    const b = pts[i] as { x: number; z: number };
    lengths.push((lengths[i - 1] as number) + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const total = lengths[lengths.length - 1] as number;
  const rise = entry.y - exit.y;
  return pts.map((p, i) => ({ x: p.x, y: exit.y + (rise * (lengths[i] as number)) / total, z: p.z }));
}

/** Volumes along the rail, clear of the volume of M09 itself. */
function railVolumes(path: readonly Vec3Like[]): Box3[] {
  const boxes: Box3[] = [];
  const chunk = 8;
  for (let i = 0; i < path.length - 1; i += chunk) {
    const part = path.slice(i, Math.min(path.length, i + chunk + 1));
    const xs = part.map((p) => p.x);
    const ys = part.map((p) => p.y);
    const zs = part.map((p) => p.z);
    boxes.push({
      min: { x: Math.min(...xs) - 0.12, y: Math.min(...ys) - 0.15, z: Math.min(...zs) - 0.12 },
      max: { x: Math.max(...xs) + 0.12, y: Math.max(...ys) + 0.3, z: Math.max(...zs) + 0.12 },
    });
  }
  const first = boxes[0] as Box3;
  boxes[0] = { min: { ...first.min, z: Math.max(first.min.z, gate.exit.position.z) }, max: first.max };
  const last = boxes[boxes.length - 1] as Box3;
  boxes[boxes.length - 1] = { min: last.min, max: { ...last.max, z: Math.min(last.max.z, gate.entry.position.z) } };
  return boxes;
}

/**
 * The return rail. The eleven marbles wait on its last stretch, each behind a pin, and are released `interval` seconds apart;
 * on the rail marbles are held at `cruiseSpeed`, and on the last stretch at `entrySpeed`.
 */
export function createLoop(interval: number, cruiseSpeed = 0.5, entrySpeed = cruiseSpeed): Loop {
  const path = returnPath();
  const boxes = railVolumes(path);
  const holds = boxes.slice(-3);

  const slots: { marble: Vec3Like; pin: Vec3Like }[] = [];
  const end = path[path.length - 1] as Vec3Like;
  const before = path[path.length - 2] as Vec3Like;
  const slope = (end.y - before.y) / (end.z - before.z);
  for (let j = 0; j < MARBLES; j++) {
    const z = end.z - 0.12 - j * SPACING;
    const y = end.y - slope * (end.z - z);
    slots.push({ marble: { x: end.x, y, z }, pin: { x: end.x, y: y - 0.004, z: z + MARBLE.radius + 0.0035 } });
  }

  const definition: StageDefinition = {
    id: "M30",
    entry: { position: gate.exit.position, heading: Math.PI / 2 },
    exit: { position: gate.entry.position, heading: Math.PI / 2 },
    volumes: boxes,
    holdZones: holds,
    initialMarbles: slots.map((s) => s.marble),
    plate: { position: { x: 0, y: 5, z: 0 }, yaw: 0 },
    sound: { pass: { preset: "bell" } },
    create(ctx): StageInstance {
      ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
      const pins: RAPIER.RigidBody[] = [];
      let time = 0;
      const segments = path.slice(1).map((b, i) => {
        const a = path[i] as Vec3Like;
        const d = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
        const length = d.length();
        return { a, d: d.divideScalar(length), length };
      });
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
            const release = 0.5 + j * interval;
            if (time >= release && time < release + dt * 1.5) {
              pins[j]?.setNextKinematicTranslation({ x: s.pin.x, y: s.pin.y - 0.05, z: s.pin.z });
            }
          });
          for (const { body } of ctx.marbles()) {
            const p = body.translation();
            if (!boxes.some((b) => inBox(p, b))) continue;
            let best: { d: Vector3; dist: number } | null = null;
            for (const seg of segments) {
              const rel = new Vector3(p.x - seg.a.x, p.y - seg.a.y, p.z - seg.a.z);
              const s = rel.dot(seg.d);
              if (s < 0 || s > seg.length) continue;
              const dist = rel.addScaledVector(seg.d, -s).length();
              if (dist < TUBE && (best === null || dist < best.dist)) best = { d: seg.d, dist };
            }
            if (best === null) continue;
            const v = body.linvel();
            const along = v.x * best.d.x + v.y * best.d.y + v.z * best.d.z;
            const target = holds.some((h) => inBox(p, h)) ? entrySpeed : cruiseSpeed;
            // Cancel gravity along the slope and speed up towards the cruise speed; never brake.
            const accel = GRAVITY * best.d.y + Math.min(CRUISE_MAX_ACCEL, Math.max(0, CRUISE_GAIN * (target - along)));
            const k = MARBLE_MASS * accel * dt;
            body.applyImpulse({ x: best.d.x * k, y: best.d.y * k, z: best.d.z * k }, true);
          }
        },
      };
    },
  };
  return { definition };
}
