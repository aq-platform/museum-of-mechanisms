import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, CylinderGeometry, Mesh } from "three";
import { MARBLE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import { inBox } from "../../tracker";
import type { StageDefinition, StageInstance, Vec3Like } from "../../types";
import { collider, gutter, instanced } from "./slabs";
import type { Slab } from "./slabs";
import { FALL, RAMP_COUNT, TRACK, entryPath, exitPath, exitTray, laneX, ramps, turnPath } from "./track";
import type { Ramp } from "./track";

/**
 * M08 Zigzag ladder (spec section 5). Six brass ramps side by side, each sloping the opposite way to the one before. A
 * marble rolls down one, drops onto a tray, turns through a half circle and rolls back down the next, so it reverses
 * direction on each of the six ramps. Every drop rings a note, and the notes climb the ladder.
 * Marbles move only by gravity and collision: the ramps, trays and walls are fixed.
 */

const layout = stageLayout("M08");
const BOX = layout.volumes[0] as (typeof layout.volumes)[number];

/** An impact harder than this (change of vertical speed, m/s) rings. */
const IMPACT = 0.25;
/** A marble is on lane `k` when it is within this of the lane's x (m). */
const LANE_HALF = 0.06;

export const stage: StageDefinition = {
  id: "M08",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: 3.55, y: 5.9, z: -0.75 }, yaw: 1.88 },
  sound: { pass: { preset: "tick", pitch: 1.7, gain: 0.5 } },
  create(ctx): StageInstance {
    const { rapier, rt, root } = ctx;
    const list = ramps();
    const entry = entryPath();
    const exit = exitPath();
    const tray = exitTray(list);
    const gutters = [
      ...list.map((r) => gutter([r.from, r.to])),
      ...list.slice(0, -1).map((_, k) => gutter(turnPath(list, k), FALL)),
      gutter(tray, FALL),
    ];
    const floors: Slab[] = gutters.flatMap((g) => g.floors);
    const walls: Slab[] = gutters.flatMap((g) => g.walls);
    const brass = rt.materials.get("brass");
    const glass = rt.materials.get("glass");
    const wood = rt.materials.get("wood");
    const steel = rt.materials.get("steel");

    root.add(instanced(floors, brass));
    root.add(instanced(walls, glass));
    root.add(railMesh(entry, steel));
    root.add(railMesh(exit, steel));

    const base = new Mesh(new BoxGeometry(BOX.max.x - BOX.min.x - 0.1, 0.04, BOX.max.z - BOX.min.z - 0.1), wood);
    base.position.set((BOX.min.x + BOX.max.x) / 2, BOX.min.y + 0.02, (BOX.min.z + BOX.max.z) / 2);
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);

    // Brass posts hold the ramps, the trays and the rails up.
    const baseTop = BOX.min.y + 0.04;
    const postGeometry = new CylinderGeometry(0.006, 0.006, 1, 8);
    const post = (p: Vec3Like): void => {
      const height = p.y - MARBLE.radius - TRACK.floorThickness - 0.002 - baseTop;
      if (height <= 0.01) return;
      const mesh = new Mesh(postGeometry, brass);
      mesh.scale.y = height;
      mesh.position.set(p.x, baseTop + height / 2, p.z);
      mesh.castShadow = true;
      root.add(mesh);
    };
    list.forEach((r) => {
      post(r.from);
      post(r.to);
    });
    list.slice(0, -1).forEach((_, k) => {
      for (const p of turnPath(list, k)) post(p);
    });
    post(tray[1] as Vec3Like);
    post(exit[0] as Vec3Like);

    // Per-marble bookkeeping: the next ramp each marble should go down, its last height speed and place.
    const lastVy = new Map<number, number>();
    const lastZ = new Map<number, number>();
    const next = new Map<number, number>();
    const strikes = new Array<number>(RAMP_COUNT).fill(0);
    let ladders = 0;
    let violations = 0;

    const lane = (x: number): number => {
      const k = Math.round((laneX(0) - x) / TRACK.pitch);
      return k >= 0 && k < RAMP_COUNT && Math.abs(x - laneX(k)) < LANE_HALF ? k : -1;
    };
    const crosses = (r: Ramp, z0: number, z1: number): boolean => {
      const mid = (r.from.z + r.to.z) / 2;
      return (z0 - mid) * (z1 - mid) <= 0 && (z1 - z0) * r.dir > 0;
    };

    return {
      build(world: RAPIER.World) {
        addRail(rapier, world, entry);
        addRail(rapier, world, exit);
        const body = world.createRigidBody(rapier.RigidBodyDesc.fixed());
        for (const s of floors) world.createCollider(collider(rapier, s), body);
        for (const s of walls) world.createCollider(collider(rapier, s, true), body);
      },
      reset() {
        lastVy.clear();
        lastZ.clear();
        next.clear();
        strikes.fill(0);
        ladders = 0;
        violations = 0;
      },
      step() {
        for (const { id, body } of ctx.marbles()) {
          const p = body.translation();
          const vy = body.linvel().y;
          if (!inBox(p, BOX)) {
            next.delete(id);
            lastVy.delete(id);
            lastZ.delete(id);
            continue;
          }
          const before = lastVy.get(id) ?? 0;
          const k = lane(p.x);
          // A drop that lands rings the note of the lane it lands in.
          if (before < -IMPACT && vy > before + IMPACT && k >= 0) {
            rt.audio.impulse(p, { preset: "clank", pitch: 0.8 + 0.12 * k, gain: Math.min(1, 0.2 - before * 0.4) });
          }
          lastVy.set(id, vy);
          const z0 = lastZ.get(id);
          lastZ.set(id, p.z);
          if (z0 === undefined || k < 0) continue;
          const r = list[k] as Ramp;
          if (!crosses(r, z0, p.z)) continue;
          const want = next.get(id) ?? 0;
          if (k === want) {
            strikes[k] = (strikes[k] as number) + 1;
            next.set(id, k + 1 === RAMP_COUNT ? 0 : k + 1);
            if (k + 1 === RAMP_COUNT) ladders++;
          } else if (k > want) {
            violations++;
          }
        }
      },
      metrics() {
        return { ladders, orderViolations: violations, rampsRun: [...strikes] };
      },
    };
  },
};
