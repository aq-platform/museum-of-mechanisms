import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { fillerStrings, bridge } from "../../../../tests/fixtures/filler";
import { STAGES } from "../../../catalog";
import { GRAVITY, MARBLE, MARBLE_MASS } from "../../constants";
import { addRail } from "../../rail";
import type { Box3, Port, StageContext, StageDefinition, StageInstance, Vec3Like } from "../../types";

/** Stage ids in the order a marble meets them after M21, round a closed loop back to M20, which feeds M21. */
const LOOP_IDS = ["M22", "M23", "M24", "M25", "M26", "M27", "M28", "M29", "M30", "M01", "M02", "M20"] as const;

/** The magazine lets one marble go this often at the start (s): the worst-case arrival spacing at M21. */
export const FEED_INTERVAL = 2;
const FIRST_RELEASE = 0.5;
const SLOT_SPACING = 0.06;
const PIN_DROP = 0.05;
/** Marbles on the magazine's rail are held at this speed (m/s), as the fillers hold theirs: the rail curves, and a bare marble slows on it. */
const CRUISE_SPEED = 0.55;

interface Segment { a: Vec3Like; dir: Vec3Like; length: number }
const rails = new WeakMap<readonly Vec3Like[], { segments: Segment[]; box: Box3 }>();

/** A rail guide and cruise drive for this test loop, including its magazine. */
function cruise(path: readonly Vec3Like[], ctx: StageContext, dt: number): void {
  let rail = rails.get(path);
  if (rail === undefined) {
    const segments = path.slice(1).map((b, i) => {
      const a = path[i]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      return { a, length, dir: { x: (b.x - a.x) / length, y: (b.y - a.y) / length, z: (b.z - a.z) / length } };
    });
    rail = { segments, box: {
      min: { x: Math.min(...path.map((p) => p.x)) - 0.05, y: Math.min(...path.map((p) => p.y)) - 0.05, z: Math.min(...path.map((p) => p.z)) - 0.05 },
      max: { x: Math.max(...path.map((p) => p.x)) + 0.05, y: Math.max(...path.map((p) => p.y)) + 0.05, z: Math.max(...path.map((p) => p.z)) + 0.05 },
    } };
    rails.set(path, rail);
  }
  const { min, max } = rail.box;
  for (const { body } of ctx.marbles()) {
    const p = body.translation();
    if (p.x < min.x || p.x > max.x || p.y < min.y || p.y > max.y || p.z < min.z || p.z > max.z) continue;
    let best: { dir: Vec3Like; offset: Vec3Like; distance: number } | null = null;
    for (const { a, dir, length } of rail.segments) {
      const x = p.x - a.x, y = p.y - a.y, z = p.z - a.z;
      const along = Math.max(0, Math.min(length, x * dir.x + y * dir.y + z * dir.z));
      const offset = { x: x - along * dir.x, y: y - along * dir.y, z: z - along * dir.z };
      const distance = Math.hypot(offset.x, offset.y, offset.z);
      if (distance < 0.05 && (best === null || distance < best.distance)) best = { dir, offset, distance };
    }
    if (best === null) continue;
    const { dir, offset } = best;
    const v = body.linvel();
    const along = v.x * dir.x + v.y * dir.y + v.z * dir.z;
    const accel = GRAVITY * dir.y + Math.min(1.5, 6 * (CRUISE_SPEED - along));
    const projection = offset.x * dir.x + offset.y * dir.y + offset.z * dir.z;
    let gx = -400 * (offset.x - dir.x * projection) - 40 * (v.x - dir.x * along);
    let gy = -400 * (offset.y - dir.y * projection) - 40 * (v.y - dir.y * along);
    let gz = -400 * (offset.z - dir.z * projection) - 40 * (v.z - dir.z * along);
    const magnitude = Math.hypot(gx, gy, gz);
    if (magnitude > 30) { gx *= 30 / magnitude; gy *= 30 / magnitude; gz *= 30 / magnitude; }
    const k = MARBLE_MASS * dt;
    body.applyImpulse({ x: (gx + dir.x * accel) * k, y: (gy + dir.y * accel) * k, z: (gz + dir.z * accel) * k }, true);
  }
}

const deg = (d: number): number => (d * Math.PI) / 180;

/**
 * A test-only magazine in place of M30: eleven marbles on a standard rail, each held by a pin that drops `FEED_INTERVAL`
 * seconds after the one ahead of it, so the marbles reach the next stage at the spacing the plan names as the worst case.
 * (The filler magazine releases them 5 s apart.)
 */
function magazine(entry: Port, exit: Port): StageDefinition {
  const path = bridge(entry, exit);
  const at = (s: number): Vec3Like => {
    let left = s;
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i] as Vec3Like;
      const b = path[i + 1] as Vec3Like;
      const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      if (left <= len || i + 2 === path.length) {
        const t = left / len;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
      }
      left -= len;
    }
    throw new Error("path too short");
  };
  const slots = Array.from({ length: 11 }, (_, j) => {
    const s = 0.25 + j * SLOT_SPACING;
    return { marble: at(s), pin: at(s + MARBLE.radius + 0.0035) };
  });
  const xs = path.map((p) => p.x);
  const zs = path.map((p) => p.z);
  const ys = path.map((p) => p.y);
  const box: Box3 = {
    min: { x: Math.min(...xs) - 0.15, y: Math.min(...ys) - 0.1, z: Math.min(...zs) - 0.15 },
    max: { x: Math.max(...xs) + 0.15, y: Math.max(...ys) + 0.15, z: Math.max(...zs) + 0.15 },
  };
  return {
    id: "M30",
    entry,
    exit,
    volumes: [box],
    holdZones: [box],
    initialMarbles: slots.map((slot) => slot.marble),
    plate: { position: { x: 0, y: 2, z: 0 }, yaw: 0 },
    sound: { pass: { preset: "tick", gain: 0.2 } },
    create(ctx): StageInstance {
      const pins: RAPIER.RigidBody[] = [];
      let time = 0;
      return {
        build(world) {
          addRail(ctx.rapier, world, path);
          pins.length = 0;
          for (const slot of slots) {
            const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(slot.pin.x, slot.pin.y - 0.004, slot.pin.z));
            world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.003, 0.02, 0.003), body);
            pins.push(body);
          }
        },
        reset() {
          time = 0;
        },
        step(dt) {
          time += dt;
          cruise(path, ctx, dt);
          slots.forEach((slot, j) => {
            const release = FIRST_RELEASE + (slots.length - 1 - j) * FEED_INTERVAL;
            if (time >= release && time < release + dt * 1.5) {
              pins[j]?.setNextKinematicTranslation({ x: slot.pin.x, y: slot.pin.y - 0.004 - PIN_DROP, z: slot.pin.z });
            }
          });
        },
      };
    },
  };
}

/**
 * M21 and a loop of test-only fillers that carries its marbles round and back to its entry: a stadium of gentle arcs and
 * straight legs that descends by exactly the height M21 climbs, with a magazine on the bottom arc that lets a marble go every
 * `FEED_INTERVAL` seconds. The local magazine controls arrival spacing independently of the full circuit
 * and its five-second magazine releases.
 */
export function loopAroundM21(stage: StageDefinition): StageDefinition[] {
  const { entry, exit } = stage;
  const top = 1.2;
  const topCentre = { x: exit.position.x + top, z: exit.position.z - 0.9 };
  const eastX = exit.position.x + 2 * top;
  const bottom = (eastX - entry.position.x) / 2;
  const southZ = 2.4;
  const bottomCentre = { x: eastX - bottom, z: southZ };

  // Waypoints on the centre line, each with its heading: a straight leg north, the top arc, a leg south, the bottom arc and a leg north.
  const points: { x: number; z: number; heading: number }[] = [{ x: exit.position.x, z: exit.position.z, heading: deg(-90) }];
  points.push({ x: exit.position.x, z: topCentre.z, heading: deg(-90) });
  for (const h of [-45, 0, 45, 90]) points.push({ x: topCentre.x + top * Math.sin(deg(h)), z: topCentre.z - top * Math.cos(deg(h)), heading: deg(h) });
  points.push({ x: eastX, z: (topCentre.z + southZ) / 2, heading: deg(90) });
  points.push({ x: eastX, z: southZ, heading: deg(90) });
  for (const h of [135, 180, 225, 270]) {
    points.push({ x: bottomCentre.x + bottom * Math.sin(deg(h)), z: bottomCentre.z - bottom * Math.cos(deg(h)), heading: deg(h) });
  }
  points.push({ x: entry.position.x, z: entry.position.z, heading: deg(270) });

  // Height falls evenly along the loop, from M21's exit down to its entry.
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - (points[i] as { x: number }).x, p.z - (points[i] as { z: number }).z));
  const total = lengths.reduce((a, b) => a + b, 0);
  let run = 0;
  const ports: Port[] = points.map((p, i) => {
    if (i > 0) run += lengths[i - 1] as number;
    const y = exit.position.y + ((entry.position.y - exit.position.y) * run) / total;
    return { position: { x: p.x, y, z: p.z }, heading: p.heading };
  });
  return [
    stage,
    ...LOOP_IDS.map((id, i): StageDefinition => {
      const ports2 = { entry: ports[i] as Port, exit: ports[i + 1] as Port };
      if (id === "M30") return magazine(ports2.entry, ports2.exit);
      // This local loop uses its own ports, so derive its bounds from its own rail.
      const path = bridge(ports2.entry, ports2.exit);
      const box: Box3 = {
        min: { x: Math.min(...path.map((p) => p.x)) - 0.1, y: Math.min(...path.map((p) => p.y)) - 0.1, z: Math.min(...path.map((p) => p.z)) - 0.1 },
        max: { x: Math.max(...path.map((p) => p.x)) + 0.1, y: Math.max(...path.map((p) => p.y)) + 0.1, z: Math.max(...path.map((p) => p.z)) + 0.1 },
      };
      return {
        id, ...ports2, volumes: [box],
        plate: { position: ports2.entry.position, yaw: 0 },
        sound: { pass: { preset: "tick", gain: 0.2 } },
        create(ctx): StageInstance {
          return {
            build(world) { addRail(ctx.rapier, world, path); },
            step(dt) { cruise(path, ctx, dt); },
          };
        },
      };
    }),
  ];
}

/** Strings for every stage but the real ones. */
export function loopStrings(real: readonly string[]): Record<string, unknown> {
  return fillerStrings(STAGES.map((s) => s.id).filter((id) => !real.includes(id)));
}
