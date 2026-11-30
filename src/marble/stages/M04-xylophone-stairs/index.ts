import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, CylinderGeometry, Mesh, Quaternion, Vector3 } from "three";
import { MARBLE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import { inBox } from "../../tracker";
import type { StageDefinition, StageInstance, Vec3Like } from "../../types";
import { UP, cheeks, collider, gutter, instanced } from "./slabs";
import type { Slab } from "./slabs";
import {
  BAR_COUNT,
  ENTRY,
  EXIT,
  FLIGHT,
  TRACK,
  TRAY_A_Y,
  TRAY_B_Y,
  X_BACK,
  X_GO,
  arrivalEdge,
  bars,
  departureEdge,
  entryPath,
  exitPath,
  exitTray,
  turnPath,
} from "./track";
import type { Bar } from "./track";

/**
 * M04 Xylophone stairs (spec section 5). Eight brass bars form a staircase, each shorter and so higher in pitch than the
 * one before. A marble rolls off the entry rail, drops from bar to bar and strikes each in turn, so a rising scale rings
 * out. Four bars take it down the east side, a gutter turns it round and four more bring it to the standard rail of the exit
 * port.
 * Marbles move only by gravity and collision: the bars, tray and gutter are fixed.
 */

const layout = stageLayout("M04");
const BOX = layout.volumes[0] as (typeof layout.volumes)[number];

/** A marble touching a bar is within this of its surface (m). */
const TOUCH = 0.0015;
/** An impact slower than this does not ring (m/s). */
const QUIET = 0.08;
/** Top of the base slab the stairs stand on. */
const BASE_TOP = BOX.min.y + 0.04;
/** Tolerance around a bar's footprint, so a marble landing on its edge still counts (m). */
const EDGE = 0.005;

export const stage: StageDefinition = {
  id: "M04",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: 3.55, y: 9.95, z: -1.25 }, yaw: 0.96 },
  sound: { pass: { preset: "tick", pitch: 1.5, gain: 0.5 } },
  create(ctx): StageInstance {
    const { rapier, rt, root } = ctx;
    const list = bars();
    const entry = entryPath();
    const exit = exitPath();
    const turn = turnPath(list);
    const tray = exitTray(list);
    const gutters = [gutter(turn), gutter(tray)];
    const floors = gutters.flatMap((g) => g.floors);
    const walls = gutters.flatMap((g) => g.walls);
    const going = list.slice(0, FLIGHT);
    const coming = list.slice(FLIGHT);
    const sides = [
      ...cheeks(
        X_GO,
        [{ from: TRACK.railEnd, level: ENTRY.position.y }, ...going.map((b) => ({ from: arrivalEdge(b), level: b.top.y + MARBLE.radius }))],
        departureEdge(going[FLIGHT - 1] as Bar),
        TRAY_A_Y,
      ),
      ...cheeks(
        X_BACK,
        [{ from: TRACK.trayBEnd, level: TRAY_B_Y }, ...coming.map((b) => ({ from: arrivalEdge(b), level: b.top.y + MARBLE.radius }))],
        departureEdge(coming[FLIGHT - 1] as Bar),
        EXIT.position.y,
      ),
    ];
    const brass = rt.materials.get("brass");
    const wood = rt.materials.get("wood");
    const steel = rt.materials.get("steel");

    // Bars are fixed slabs tilted a little towards the way down; the top face is where the marble strikes.
    const barSlabs: Slab[] = list.map((b) => {
      const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), b.dir * b.tilt);
      return {
        centre: new Vector3(b.top.x, b.top.y, b.top.z).addScaledVector(UP.clone().applyQuaternion(tilt), -TRACK.barThickness / 2),
        quaternion: tilt,
        size: new Vector3(b.length, TRACK.barThickness, b.width),
      };
    });
    barSlabs.forEach((slab, i) => {
      const b = list[i] as Bar;
      const mesh = new Mesh(new BoxGeometry(1, 1, 1), brass);
      mesh.position.copy(slab.centre);
      mesh.quaternion.copy(slab.quaternion);
      mesh.scale.copy(slab.size);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      // A wooden tread under the middle of the bar, standing on the base.
      const treadTop = b.top.y - TRACK.barThickness - 0.004;
      const tread = new Mesh(new BoxGeometry(0.04, treadTop - BASE_TOP, b.width * 0.8), wood);
      tread.position.set(b.top.x, (BASE_TOP + treadTop) / 2, b.top.z);
      tread.castShadow = true;
      tread.receiveShadow = true;
      root.add(tread);
    });

    root.add(instanced(floors, brass));
    root.add(instanced(walls, wood));
    root.add(instanced(sides, wood));
    root.add(railMesh(entry, steel));
    root.add(railMesh(exit, steel));

    const base = new Mesh(new BoxGeometry(BOX.max.x - BOX.min.x - 0.1, 0.04, BOX.max.z - BOX.min.z - 0.1), wood);
    base.position.set((BOX.min.x + BOX.max.x) / 2, BOX.min.y + 0.02, (BOX.min.z + BOX.max.z) / 2);
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);

    // Brass posts hold the entry rail, the gutter and the exit rail up.
    const postGeometry = new CylinderGeometry(0.006, 0.006, 1, 8);
    const post = (p: Vec3Like, below: number): void => {
      const height = p.y - below - BASE_TOP;
      if (height <= 0.01) return;
      const mesh = new Mesh(postGeometry, brass);
      mesh.scale.y = height;
      mesh.position.set(p.x, BASE_TOP + height / 2, p.z);
      mesh.castShadow = true;
      root.add(mesh);
    };
    post(entry[1] as Vec3Like, 0.02);
    turn.forEach((p, i) => {
      if (i % 6 === 0) post(p, MARBLE.radius + TRACK.floorThickness + 0.002);
    });
    post(tray[1] as Vec3Like, MARBLE.radius + TRACK.floorThickness + 0.002);
    post(exit[1] as Vec3Like, 0.02);

    // Per-marble strike bookkeeping: which bar each marble should strike next, and which it is touching now.
    const touching = new Set<string>();
    const lastVy = new Map<number, number>();
    const next = new Map<number, number>();
    const strikes = new Array<number>(BAR_COUNT).fill(0);
    let scales = 0;
    let violations = 0;

    return {
      build(world: RAPIER.World) {
        addRail(rapier, world, entry);
        addRail(rapier, world, exit);
        const body = world.createRigidBody(rapier.RigidBodyDesc.fixed());
        for (const s of [...barSlabs, ...floors]) world.createCollider(collider(rapier, s), body);
        for (const s of [...walls, ...sides]) world.createCollider(collider(rapier, s, true), body);
      },
      reset() {
        touching.clear();
        lastVy.clear();
        next.clear();
        strikes.fill(0);
        scales = 0;
        violations = 0;
      },
      step() {
        for (const { id, body } of ctx.marbles()) {
          const p = body.translation();
          const vy = body.linvel().y;
          if (!inBox(p, BOX)) {
            next.delete(id);
            lastVy.set(id, vy);
            continue;
          }
          for (const b of list) {
            const key = `${id}:${b.index}`;
            const dz = p.z - b.top.z;
            const height = (p.y - (b.top.y - b.dir * dz * Math.tan(b.tilt))) * Math.cos(b.tilt) - MARBLE.radius;
            const on =
              Math.abs(dz) < b.width / 2 + EDGE && Math.abs(p.x - b.top.x) < b.length / 2 && height < TOUCH && height > -0.01;
            if (!on) {
              touching.delete(key);
            } else if (!touching.has(key)) {
              touching.add(key);
              const speed = Math.max(0, -(lastVy.get(id) ?? 0));
              const want = next.get(id) ?? 0;
              if (b.index === want) {
                if (speed > QUIET) {
                  rt.audio.impulse(b.top, { preset: "chime", pitch: b.note, gain: Math.min(1, 0.2 + speed * 0.5) });
                }
                next.set(id, want + 1);
                strikes[b.index] = (strikes[b.index] as number) + 1;
                if (b.index === BAR_COUNT - 1) scales++;
              } else if (b.index > want) {
                violations++;
              }
            }
          }
          lastVy.set(id, vy);
        }
      },
      metrics() {
        return { scales, orderViolations: violations, strikes: [...strikes] };
      },
    };
  },
};
