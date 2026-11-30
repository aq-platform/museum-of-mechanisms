import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { Vector3 } from "three";
import { STAGES } from "../../src/catalog";
import * as ui from "../../src/strings/ui";
import { GRAVITY, MARBLE, MARBLE_MASS } from "../../src/marble/constants";
import { STAGE_LAYOUT } from "../../src/marble/layout";
import { addRail, railMesh } from "../../src/marble/rail";
import { inBox } from "../../src/marble/tracker";
import type { Box3, Port, StageDefinition, StageInstance, Vec3Like } from "../../src/marble/types";

/**
 * A stand-in for any unbuilt marble machine stage. It is a standard rail from its entry port to its exit port, laid on the
 * stage's own ports and volumes from `layout.ts` so that it can sit next to any real stage, with a cruise controller that
 * holds marbles on it at a steady speed and keeps them on the rail line (a stand-in for the real stage's own drive and
 * guides), so any run of fillers closes into a loop. M30 holds eleven marbles behind pins and releases them about 5 s
 * apart; M13 holds one. Test code only: it is never part of the museum.
 */

export const CRUISE_SPEED = 0.55;
const CRUISE_GAIN = 6;
const CRUISE_MAX_ACCEL = 1.5;
/** The guide pulls a marble back to the rail line like a spring (1/s²) with critical damping (1/s), up to a limit (m/s²). */
const GUIDE_STIFFNESS = 400;
const GUIDE_DAMPING = 2 * Math.sqrt(GUIDE_STIFFNESS);
const GUIDE_MAX_ACCEL = 30;
/** The rail is a polyline: a new segment starts when the curve has turned this far (radians) or run this far (m). */
const TURN = (8 * Math.PI) / 180;
const MAX_SEGMENT = 0.4;
const DENSE = 200;
const MIN_REACH = 0.2;
/** Steep stages stretch the curve's tangents by this much of their height change, so that the rail bends gently. */
const RISE_REACH = 0.6;
const TUBE = 0.05;
const MARGIN = 0.1;
const PIN_RETRACT = 0.05;
const MAGAZINE_SPACING = 0.06;
const MAGAZINE_FIRST_RELEASE = 0.5;
const MAGAZINE_INTERVAL = 5;

/** How a filler's rail leaves its entry and joins its exit when the plain curve between the ports does not fit. */
interface Shape {
  /** A straight run along the entry heading before the curve (m). */
  readonly lead?: number;
  /** The length of the curve's end tangents (m); the horizontal distance between the ports by default. */
  readonly reach?: number;
  /** Points the curve passes through in order, each with the direction and size of its tangent. */
  readonly via?: readonly { readonly at: Vec3Like; readonly tangent: Vec3Like }[];
}

/**
 * Stages whose ports are too close together for their height difference, or too near the edge of the stage's volumes,
 * for the plain curve to stay inside them. M01 is the lift: its rail climbs the whole machine in 1.4 m of floor space,
 * bending up gently at the foot and over at the top, and the guide holds the marbles on it where it is near vertical.
 */
const SHAPE: Readonly<Record<string, Shape>> = {
  M01: {
    via: [
      { at: { x: 4, y: 0.9, z: 0.35 }, tangent: { x: 0, y: 1.2, z: 0 } },
      { at: { x: 3.8, y: 10.7, z: 0.1 }, tangent: { x: -0.1, y: 1.2, z: 0 } },
    ],
    reach: 0.5,
  },
  M02: { lead: 1.8, reach: 0.8 },
};

/** The ports of stage `index` (0 for M01) in the machine plan, which real stages are built on too. */
export function layoutPorts(index: number): { entry: Port; exit: Port } {
  const { entry, exit } = STAGE_LAYOUT[index] as (typeof STAGE_LAYOUT)[number];
  return { entry, exit };
}

/**
 * A smooth path between two ports: horizontal at both ends, a cubic Hermite curve between, shaped by `shape`. Few long
 * segments where it is gentle, short ones where it turns.
 */
export function bridge(entry: Port, exit: Port, shape: Shape = {}): Vec3Like[] {
  const lead = shape.lead ?? 0;
  const dir0 = new Vector3(Math.cos(entry.heading), 0, Math.sin(entry.heading));
  const start = new Vector3(entry.position.x, entry.position.y, entry.position.z);
  const p0 = start.clone().addScaledVector(dir0, lead);
  const p1 = new Vector3(exit.position.x, exit.position.y, exit.position.z);
  const reach = shape.reach ?? Math.max(Math.hypot(p1.x - p0.x, p1.z - p0.z), RISE_REACH * Math.abs(p1.y - p0.y), MIN_REACH);
  const knots = [
    { p: p0, t: dir0.clone().multiplyScalar(reach) },
    ...(shape.via ?? []).map((v) => ({ p: new Vector3(v.at.x, v.at.y, v.at.z), t: new Vector3(v.tangent.x, v.tangent.y, v.tangent.z) })),
    { p: p1, t: new Vector3(Math.cos(exit.heading), 0, Math.sin(exit.heading)).multiplyScalar(reach) },
  ];
  const dense: Vector3[] = [];
  for (let k = 0; k + 1 < knots.length; k++) {
    const a = knots[k] as (typeof knots)[number];
    const b = knots[k + 1] as (typeof knots)[number];
    for (let i = k === 0 ? 0 : 1; i <= DENSE; i++) {
      const t = i / DENSE;
      const h00 = 2 * t ** 3 - 3 * t ** 2 + 1;
      const h10 = t ** 3 - 2 * t ** 2 + t;
      const h01 = -2 * t ** 3 + 3 * t ** 2;
      const h11 = t ** 3 - t ** 2;
      dense.push(a.p.clone().multiplyScalar(h00).addScaledVector(a.t, h10).addScaledVector(b.p, h01).addScaledVector(b.t, h11));
    }
  }
  // Keep a sample where the curve has turned by TURN since the last segment began, or has run MAX_SEGMENT.
  const out: Vector3[] = lead > 0 ? [start, dense[0] as Vector3] : [dense[0] as Vector3];
  let anchor = 0;
  let heading: Vector3 | null = null;
  for (let i = 1; i < dense.length; i++) {
    const step = (dense[i] as Vector3).clone().sub(dense[i - 1] as Vector3);
    if (step.lengthSq() < 1e-12) continue;
    step.normalize();
    heading ??= step;
    const turned = Math.acos(Math.min(1, heading.dot(step)));
    const run = (dense[i] as Vector3).distanceTo(dense[anchor] as Vector3);
    if (i === dense.length - 1 || turned >= TURN || run >= MAX_SEGMENT) {
      out.push(dense[i] as Vector3);
      anchor = i;
      heading = null;
    }
  }
  return out.map((p) => ({ x: p.x, y: p.y, z: p.z }));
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

/** The rail line of the filler for stage `id`: the centre of the marble from the entry port to the exit port. */
export function fillerPath(id: string, ports?: { entry: Port; exit: Port }): Vec3Like[] {
  const index = STAGES.findIndex((s) => s.id === id);
  if (index < 0) throw new Error(`${id} is not a stage`);
  const { entry, exit } = ports ?? layoutPorts(index);
  return bridge(entry, exit, SHAPE[id]);
}

/** A filler for stage `id`. `ports` defaults to the stage's ports in the machine plan. */
export function fillerStage(id: string, ports?: { entry: Port; exit: Port }): StageDefinition {
  const index = STAGES.findIndex((s) => s.id === id);
  if (index < 0) throw new Error(`${id} is not a stage`);
  const { entry, exit } = ports ?? layoutPorts(index);
  const path = fillerPath(id, { entry, exit });
  const length = pathLength(path);
  // The rail is fixed: keep its segment geometry out of the 120 Hz control loop.
  const segments = path.slice(1).map((b, i) => {
    const a = path[i] as Vec3Like;
    const dir = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
    const length = dir.length();
    const bounds = {
      min: { x: Math.min(a.x, b.x) - TUBE, y: Math.min(a.y, b.y) - TUBE, z: Math.min(a.z, b.z) - TUBE },
      max: { x: Math.max(a.x, b.x) + TUBE, y: Math.max(a.y, b.y) + TUBE, z: Math.max(a.z, b.z) + TUBE },
    };
    return { a, dir: dir.divideScalar(length), length, bounds };
  });

  const magazineCount = id === "M30" ? 11 : id === "M13" ? 1 : 0;
  // M30's magazine sits at the low end of its path, inside its hold zone; M13's marble sits mid-path.
  const slots = magazine(path, magazineCount, id === "M30" ? length - 0.08 - 10 * MAGAZINE_SPACING : length / 2);
  const planned = STAGE_LAYOUT[index] as (typeof STAGE_LAYOUT)[number];
  const volumes = planned.volumes;
  const holdZones = magazineCount > 0 ? (planned.holdZones ?? []) : [];
  const box = pathBox(path);
  const heading = planned.view.yaw;

  return {
    id,
    entry,
    exit,
    volumes,
    ...(holdZones.length > 0 ? { holdZones } : {}),
    ...(magazineCount > 0 ? { initialMarbles: slots.map((s) => s.marble) } : {}),
    plate: {
      position: { x: 4.5 * Math.cos(heading), y: planned.view.height, z: 4.5 * Math.sin(heading) },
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
          let best: { dir: Vector3; offset: Vector3; dist: number } | null = null;
          for (const { a, dir: d, length: len, bounds } of segments) {
            // A segment outside this expanded box cannot be within the guide tube.
            if (!inBox(p, bounds)) continue;
            const rel = new Vector3(p.x - a.x, p.y - a.y, p.z - a.z);
            const s = Math.min(len, Math.max(0, rel.dot(d)));
            const offset = rel.addScaledVector(d, -s);
            const dist = offset.length();
            if (dist < TUBE && (best === null || dist < best.dist)) best = { dir: d, offset, dist };
          }
          if (best === null) continue;
          const v = body.linvel();
          const along = v.x * best.dir.x + v.y * best.dir.y + v.z * best.dir.z;
          // Cancel gravity along the slope and steer the speed toward the cruise speed.
          const accel = GRAVITY * best.dir.y + Math.min(CRUISE_MAX_ACCEL, CRUISE_GAIN * (CRUISE_SPEED - along));
          // Guide: pull the marble back toward the rail line, and damp its sideways speed.
          const guide = best.offset
            .clone()
            .addScaledVector(best.dir, -best.offset.dot(best.dir))
            .multiplyScalar(-GUIDE_STIFFNESS)
            .sub(new Vector3(v.x, v.y, v.z).addScaledVector(best.dir, -along).multiplyScalar(GUIDE_DAMPING));
          if (guide.length() > GUIDE_MAX_ACCEL) guide.setLength(GUIDE_MAX_ACCEL);
          const k = MARBLE_MASS * dt;
          body.applyImpulse(
            { x: (best.dir.x * accel + guide.x) * k, y: (best.dir.y * accel + guide.y) * k, z: (best.dir.z * accel + guide.z) * k },
            true,
          );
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
 * port, so the loop stays closed; between two fillers it uses the ports of the machine plan.
 */
export function fillerCircuit(real: readonly StageDefinition[] = []): StageDefinition[] {
  const byId = new Map(real.map((d) => [d.id, d]));
  return STAGES.map((s, i) => {
    const given = byId.get(s.id);
    if (given !== undefined) return given;
    const prev = byId.get((STAGES[(i + 29) % 30] as { id: string }).id);
    const next = byId.get((STAGES[(i + 1) % 30] as { id: string }).id);
    const plan = layoutPorts(i);
    return fillerStage(s.id, { entry: prev?.exit ?? plan.entry, exit: next?.entry ?? plan.exit });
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
