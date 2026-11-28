import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { fillerStage, fillerStrings, bridge } from "../../../../tests/fixtures/filler";
import { STAGES } from "../../../catalog";
import { GRAVITY, MARBLE, MARBLE_MASS } from "../../constants";
import { addRail } from "../../rail";
import type { Box3, Port, StageDefinition, StageInstance, Vec3Like } from "../../types";

/** Stage ids in the order a marble meets them after M21, round a closed loop back to M20, which feeds M21. */
const LOOP_IDS = ["M22", "M23", "M24", "M25", "M26", "M27", "M28", "M29", "M30", "M01", "M02", "M20"] as const;

/** The magazine lets one marble go this often at the start (s): the worst-case arrival spacing at M21. */
export const FEED_INTERVAL = 2;
const FIRST_RELEASE = 0.5;
const SLOT_SPACING = 0.06;
const PIN_DROP = 0.05;
/** Marbles on the magazine's rail are held at this speed (m/s), as the fillers hold theirs: the rail curves, and a bare marble slows on it. */
const CRUISE_SPEED = 0.55;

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
          for (const { body } of ctx.marbles()) {
            const p = body.translation();
            for (let i = 0; i + 1 < path.length; i++) {
              const a = path[i] as Vec3Like;
              const b = path[i + 1] as Vec3Like;
              const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
              const len = Math.hypot(d.x, d.y, d.z);
              const dir = { x: d.x / len, y: d.y / len, z: d.z / len };
              const rel = { x: p.x - a.x, y: p.y - a.y, z: p.z - a.z };
              const along = rel.x * dir.x + rel.y * dir.y + rel.z * dir.z;
              if (along < 0 || along > len) continue;
              const off = Math.hypot(rel.x - dir.x * along, rel.y - dir.y * along, rel.z - dir.z * along);
              if (off > 0.05) continue;
              const v = body.linvel();
              const speed = v.x * dir.x + v.y * dir.y + v.z * dir.z;
              const accel = GRAVITY * dir.y + Math.max(-1.5, Math.min(1.5, 6 * (CRUISE_SPEED - speed)));
              const k = MARBLE_MASS * accel * dt;
              body.applyImpulse({ x: dir.x * k, y: dir.y * k, z: dir.z * k }, true);
              break;
            }
          }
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
 * `FEED_INTERVAL` seconds. The fillers of `fillerCircuit` cannot do this, because a lone real stage far from their flat ring
 * makes the filler on either side of it hook back on itself.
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
    ...LOOP_IDS.map((id, i) => {
      const ports2 = { entry: ports[i] as Port, exit: ports[i + 1] as Port };
      return id === "M30" ? magazine(ports2.entry, ports2.exit) : fillerStage(id, ports2);
    }),
  ];
}

/** Strings for every stage but the real ones. */
export function loopStrings(real: readonly string[]): Record<string, unknown> {
  return fillerStrings(STAGES.map((s) => s.id).filter((id) => !real.includes(id)));
}
