import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { Vector3 } from "three";
import { STAGES } from "../../src/catalog";
import * as ui from "../../src/strings/ui";
import { GRAVITY, MARBLE, MARBLE_MASS } from "../../src/marble/constants";
import { addRail, railMesh } from "../../src/marble/rail";
import { inBox } from "../../src/marble/tracker";
import type { Box3, Port, StageDefinition, StageInstance, Vec3Like } from "../../src/marble/types";

/**
 * A stand-in for any unbuilt marble machine stage. It is a standard rail from its entry port to its exit port, with a
 * cruise controller that holds marbles on it at a steady speed (a stand-in for the real stage's own drive), so any run of
 * fillers closes into a loop. M30 holds eleven marbles behind pins and releases them about 5 s apart; M13 holds one.
 * Test code only: it is never part of the museum.
 */

export const RING = { radius: 4, y: 2, stageSpan: (2 * Math.PI) / 30 } as const;
export const CRUISE_SPEED = 0.55;
const CRUISE_GAIN = 6;
const CRUISE_MAX_ACCEL = 1.5;
const SAMPLES = 12;
const TUBE = 0.05;
const MARGIN = 0.1;
const PIN_RETRACT = 0.05;
const MAGAZINE_SPACING = 0.06;
const MAGAZINE_FIRST_RELEASE = 0.5;
const MAGAZINE_INTERVAL = 5;

const at = (theta: number): Vec3Like => ({ x: RING.radius * Math.cos(theta), y: RING.y, z: RING.radius * Math.sin(theta) });

/** The default ports of stage `index` (0 for M01): an arc of a flat ring around the machine's axis. */
export function ringPorts(index: number): { entry: Port; exit: Port } {
  const a = index * RING.stageSpan;
  const b = (index + 1) * RING.stageSpan;
  return {
    entry: { position: at(a), heading: a + Math.PI / 2 },
    exit: { position: at(b), heading: b + Math.PI / 2 },
  };
}

/** A smooth path between two ports: horizontal at both ends, a cubic Hermite curve between. */
export function bridge(entry: Port, exit: Port): Vec3Like[] {
  const p0 = new Vector3(entry.position.x, entry.position.y, entry.position.z);
  const p1 = new Vector3(exit.position.x, exit.position.y, exit.position.z);
  const chord = p0.distanceTo(p1);
  const m0 = new Vector3(Math.cos(entry.heading), 0, Math.sin(entry.heading)).multiplyScalar(chord);
  const m1 = new Vector3(Math.cos(exit.heading), 0, Math.sin(exit.heading)).multiplyScalar(chord);
  const out: Vec3Like[] = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const h00 = 2 * t ** 3 - 3 * t ** 2 + 1;
    const h10 = t ** 3 - 2 * t ** 2 + t;
    const h01 = -2 * t ** 3 + 3 * t ** 2;
    const h11 = t ** 3 - t ** 2;
    const p = p0.clone().multiplyScalar(h00).addScaledVector(m0, h10).addScaledVector(p1, h01).addScaledVector(m1, h11);
    out.push({ x: p.x, y: p.y, z: p.z });
  }
  return out;
}

/** The point and unit direction `distance` along a polyline. */
function along(path: readonly Vec3Like[], distance: number): { point: Vector3; dir: Vector3 } {
  let left = distance;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i] as Vec3Like;
    const b = path[i + 1] as Vec3Like;
    const d = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
    const len = d.length();
    if (left <= len || i + 2 === path.length) {
      return { point: new Vector3(a.x, a.y, a.z).addScaledVector(d, left / len), dir: d.divideScalar(len) };
    }
    left -= len;
  }
  throw new Error("path too short");
}

function pathLength(path: readonly Vec3Like[]): number {
  let total = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i] as Vec3Like;
    const b = path[i + 1] as Vec3Like;
    total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return total;
}

function pathBox(path: readonly Vec3Like[], lowY = 0.1, highY = 0.1): Box3 {
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  const zs = path.map((p) => p.z);
  return {
    min: { x: Math.min(...xs) - MARGIN, y: Math.min(...ys) - lowY, z: Math.min(...zs) - MARGIN },
    max: { x: Math.max(...xs) + MARGIN, y: Math.max(...ys) + highY, z: Math.max(...zs) + MARGIN },
  };
}

/** Marble centres of the magazine: `count` marbles in a row from `start` along the path, each with a pin ahead of it. */
function magazine(path: readonly Vec3Like[], count: number, start: number): { marble: Vec3Like; pin: Vec3Like }[] {
  return Array.from({ length: count }, (_, j) => {
    const { point, dir } = along(path, start + j * MAGAZINE_SPACING);
    const pin = point.clone().addScaledVector(dir, MARBLE.radius + 0.0035);
    return { marble: { x: point.x, y: point.y, z: point.z }, pin: { x: pin.x, y: pin.y - 0.004, z: pin.z } };
  });
}

/** A filler for stage `id`. `ports` defaults to the stage's arc of the ring. */
export function fillerStage(id: string, ports?: { entry: Port; exit: Port }): StageDefinition {
  const index = STAGES.findIndex((s) => s.id === id);
  if (index < 0) throw new Error(`${id} is not a stage`);
  const { entry, exit } = ports ?? ringPorts(index);
  const path = bridge(entry, exit);
  const length = pathLength(path);

  const magazineCount = id === "M30" ? 11 : id === "M13" ? 1 : 0;
  const slots = magazine(path, magazineCount, id === "M30" ? 0.1 : length / 2);
  const box = pathBox(path);
  const heading = Math.atan2(entry.position.z, entry.position.x);

  return {
    id,
    entry,
    exit,
    volumes: [box],
    ...(magazineCount > 0 ? { holdZones: [box] } : {}),
    ...(magazineCount > 0 ? { initialMarbles: slots.map((s) => s.marble) } : {}),
    plate: {
      position: { x: 4.5 * Math.cos(heading), y: RING.y + 0.6, z: 4.5 * Math.sin(heading) },
      yaw: Math.PI / 2 - heading,
    },
    sound: { pass: { preset: "tick", pitch: 1 + index / 30, gain: 0.5 } },
    create(ctx): StageInstance {
      ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
      const pins: RAPIER.RigidBody[] = [];
      let time = 0;
      let releases: number[] = [];
      const schedule = (): void => {
        time = 0;
        // The lead marble goes first. M30's releases are about 5 s apart, jittered from the stage's own random stream.
        releases = slots.map((_, j) =>
          id === "M30"
            ? MAGAZINE_FIRST_RELEASE + (slots.length - 1 - j) * MAGAZINE_INTERVAL + ctx.rng.range(-0.25, 0.25)
            : 2,
        );
      };
      schedule();

      const cruise = (dt: number): void => {
        for (const { body } of ctx.marbles()) {
          const p = body.translation();
          if (!inBox(p, box)) continue;
          let best: { dir: Vector3; dist: number } | null = null;
          for (let i = 0; i + 1 < path.length; i++) {
            const a = path[i] as Vec3Like;
            const b = path[i + 1] as Vec3Like;
            const d = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
            const len = d.length();
            d.divideScalar(len);
            const rel = new Vector3(p.x - a.x, p.y - a.y, p.z - a.z);
            const s = rel.dot(d);
            if (s < 0 || s > len) continue;
            const dist = rel.addScaledVector(d, -s).length();
            if (dist < TUBE && (best === null || dist < best.dist)) best = { dir: d, dist };
          }
          if (best === null) continue;
          const v = body.linvel();
          const along = v.x * best.dir.x + v.y * best.dir.y + v.z * best.dir.z;
          // Cancel gravity along the slope and steer the speed toward the cruise speed.
          const accel = GRAVITY * best.dir.y + Math.min(CRUISE_MAX_ACCEL, CRUISE_GAIN * (CRUISE_SPEED - along));
          const k = MARBLE_MASS * accel * dt;
          body.applyImpulse({ x: best.dir.x * k, y: best.dir.y * k, z: best.dir.z * k }, true);
        }
      };

      return {
        build(world) {
          addRail(ctx.rapier, world, path);
          pins.length = 0;
          for (const s of slots) {
            const body = world.createRigidBody(
              ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(s.pin.x, s.pin.y, s.pin.z),
            );
            world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.003, 0.02, 0.003), body);
            pins.push(body);
          }
        },
        reset: schedule,
        step(dt) {
          time += dt;
          slots.forEach((s, j) => {
            const release = releases[j] as number;
            if (time >= release && time < release + dt * 1.5) {
              pins[j]?.setNextKinematicTranslation({ x: s.pin.x, y: s.pin.y - PIN_RETRACT, z: s.pin.z });
            }
          });
          cruise(dt);
        },
      };
    },
  };
}

/**
 * All 30 stages: the given real ones, and a filler for every other id. A filler next to a real stage takes that stage's
 * port, so the loop stays closed; between two fillers it uses the ring.
 */
export function fillerCircuit(real: readonly StageDefinition[] = []): StageDefinition[] {
  const byId = new Map(real.map((d) => [d.id, d]));
  return STAGES.map((s, i) => {
    const given = byId.get(s.id);
    if (given !== undefined) return given;
    const prev = byId.get((STAGES[(i + 29) % 30] as { id: string }).id);
    const next = byId.get((STAGES[(i + 1) % 30] as { id: string }).id);
    const ring = ringPorts(i);
    return fillerStage(s.id, { entry: prev?.exit ?? ring.entry, exit: next?.entry ?? ring.exit });
  });
}

/** String modules for the given stage ids (default all 30), plus the museum's `ui` strings. */
export function fillerStrings(ids: readonly string[] = STAGES.map((s) => s.id)): Record<string, unknown> {
  const modules: Record<string, unknown> = { "../strings/ui.ts": ui };
  for (const id of ids) {
    const en = { name: `Filler ${id}`, placard: `A stand-in for stage ${id}.` };
    modules[`../strings/${id}.ts`] = { en, es: { name: `Relleno ${id}`, placard: `Un sustituto de la etapa ${id}.` } };
  }
  return modules;
}
