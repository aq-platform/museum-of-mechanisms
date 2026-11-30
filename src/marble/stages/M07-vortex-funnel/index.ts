import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, LatheGeometry, Mesh, TorusGeometry, Vector2 } from "three";
import type { Material } from "three";
import { MARBLE, SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { RAIL_SEAT, addRail, railMesh } from "../../rail";
import type { StageDefinition, StageInstance, Vec3Like } from "../../types";
import {
  BASE,
  CENTRE,
  ENTRY,
  EXIT,
  RIM_HEIGHT,
  RIM_RADIUS,
  THROAT_HEIGHT,
  entryPath,
  exitPath,
  TRAY,
  guardWalls,
  trayFloor,
  trayMesh,
  trayPoint,
  trayWalls,
  wallMesh,
  wallRings,
} from "./geometry";
import { OrbitCounter } from "./orbits";

const layout = stageLayout("M07");

const RINGS = 28;
const SEGMENTS = 72;
/** The loop sound follows the fastest marble on the wall: its angular speed (rad/s) sets the pitch and the volume. */
const LOOP_SPEED = { quiet: 1, nominal: 6 } as const;
/** The loop is updated every this many steps (20 times a second). */
const LOOP_EVERY = 6;

export const stage: StageDefinition = {
  id: "M07",
  entry: ENTRY,
  exit: EXIT,
  volumes: layout.volumes,
  plate: { position: { x: 3.38, y: 6.95, z: 1.0 }, yaw: Math.PI / 2 },
  sound: { pass: { preset: "chime", pitch: 1.1, gain: 0.6 } },
  create(ctx): StageInstance {
    const { rapier, rt, root } = ctx;
    const rings = wallRings(RINGS);
    const mesh = wallMesh(rings, SEGMENTS);
    const entry = entryPath();
    const exit = exitPath();
    const walls = [...trayWalls(), ...guardWalls(entry, 0.026, { start: 0.06, end: 0.06 }), ...guardWalls(exit, TRAY.neckHalf, { start: 0, end: 0.06 })];
    const floor = trayMesh();
    const orbits = new OrbitCounter();

    const brass = rt.materials.get("brass");
    const steel = rt.materials.get("steel");
    const wood = rt.materials.get("wood");
    const part = (geometry: BufferGeometry, material: Material): Mesh => {
      const m = new Mesh(geometry, material);
      m.castShadow = true;
      m.receiveShadow = true;
      root.add(m);
      return m;
    };

    // The funnel: the wall as a lathed brass sheet seen from both sides, and a ring round the rim.
    const funnelMaterial = brass.clone();
    funnelMaterial.side = DoubleSide;
    const funnel = part(
      new LatheGeometry(
        rings.map((p) => new Vector2(p.r, p.y)),
        SEGMENTS,
      ),
      funnelMaterial,
    );
    funnel.position.set(CENTRE.x, 0, CENTRE.z);
    const lip = part(new TorusGeometry(RIM_RADIUS + 0.004, 0.006, 8, SEGMENTS), brass);
    lip.rotation.x = Math.PI / 2;
    lip.position.set(CENTRE.x, RIM_HEIGHT - MARBLE.radius, CENTRE.z);

    // Rails, catch tray, base plate and the posts that hold everything up.
    root.add(railMesh(entry, steel));
    root.add(railMesh(exit, steel));
    const trayGeometry = new BufferGeometry();
    trayGeometry.setAttribute("position", new BufferAttribute(floor.vertices, 3));
    trayGeometry.setIndex(new BufferAttribute(floor.indices, 1));
    trayGeometry.computeVertexNormals();
    const trayMaterial = wood.clone();
    trayMaterial.side = DoubleSide;
    part(trayGeometry, trayMaterial);
    for (const w of walls) {
      const m = part(new BoxGeometry(2 * w.halfLength, w.top - w.bottom, 2 * w.halfThickness), wood);
      m.position.set(w.x, (w.top + w.bottom) / 2, w.z);
      m.rotation.y = w.yaw;
    }
    const base = part(new BoxGeometry(1.6, BASE.thickness, 0.8), wood);
    base.position.set((ENTRY.position.x + EXIT.position.x) / 2, BASE.top - BASE.thickness / 2, 0.4);
    const post = (x: number, z: number, top: number): void => {
      const height = top - BASE.top;
      const m = part(new CylinderGeometry(0.008, 0.008, height, 10), steel);
      m.position.set(x, BASE.top + height / 2, z);
    };
    for (const k of [0, 1, 2]) {
      const a = (2 * Math.PI * k) / 3 + Math.PI / 6;
      post(CENTRE.x + (RIM_RADIUS + 0.02) * Math.cos(a), CENTRE.z + (RIM_RADIUS + 0.02) * Math.sin(a), RIM_HEIGHT - MARBLE.radius - 0.012);
    }
    const entryEnd = entry[1] as Vec3Like;
    post(ENTRY.position.x, ENTRY.position.z + 0.04, ENTRY.position.y - RAIL_SEAT - 0.004);
    post(entryEnd.x, entryEnd.z - 0.05, entryEnd.y - RAIL_SEAT - 0.004);
    post(EXIT.position.x, EXIT.position.z + 0.04, EXIT.position.y - RAIL_SEAT - 0.004);
    post((exit[4] as Vec3Like).x, (exit[4] as Vec3Like).z, (exit[4] as Vec3Like).y - RAIL_SEAT - 0.004);

    // Posts under the two back corners of the tray.
    for (const q of [-0.14, 0.14]) {
      const p = trayPoint(-0.14, q, 0);
      post(p.x, p.z, trayFloor(-0.14, q) - 0.012);
    }

    let spin = 0;
    let steps = 0;
    const loop = rt.audio.loop({ position: { x: CENTRE.x, y: THROAT_HEIGHT, z: CENTRE.z } }, { preset: "roll", rate: 1, gain: 0 });

    return {
      build(world: RAPIER.World) {
        world.createCollider(
          rapier.ColliderDesc.trimesh(mesh.vertices, mesh.indices)
            .setFriction(SURFACE.friction)
            .setRestitution(SURFACE.restitution),
        );
        addRail(rapier, world, entry);
        addRail(rapier, world, exit);
        world.createCollider(
          rapier.ColliderDesc.trimesh(floor.vertices, floor.indices).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution),
        );
        for (const w of walls) {
          const body = world.createRigidBody(
            rapier.RigidBodyDesc.fixed()
              .setTranslation(w.x, (w.top + w.bottom) / 2, w.z)
              .setRotation({ x: 0, y: Math.sin(w.yaw / 2), z: 0, w: Math.cos(w.yaw / 2) }),
          );
          world.createCollider(
            rapier.ColliderDesc.cuboid(w.halfLength, (w.top - w.bottom) / 2, w.halfThickness)
              .setFriction(SURFACE.friction)
              .setRestitution(SURFACE.restitution),
            body,
          );
        }
      },
      reset() {
        orbits.reset();
        spin = 0;
        loop.update({ rate: 1, gain: 0 });
      },
      step() {
        steps++;
        let fastest = 0;
        for (const { id, body } of ctx.marbles()) {
          const p = body.translation();
          orbits.update(id, p);
          const dx = p.x - CENTRE.x;
          const dz = p.z - CENTRE.z;
          const r = Math.hypot(dx, dz);
          if (r > RIM_RADIUS + 0.02 || p.y < THROAT_HEIGHT - 0.03 || p.y > RIM_HEIGHT + 0.05) continue;
          const v = body.linvel();
          // Angular speed about the axis: the sideways part of the velocity over the distance from the axis.
          const omega = Math.abs(dx * v.z - dz * v.x) / Math.max(r * r, 0.0025);
          fastest = Math.max(fastest, omega);
        }
        if (steps % LOOP_EVERY === 0 && fastest !== spin) {
          spin = fastest;
          loop.update({
            rate: spin === 0 ? 1 : 0.5 + Math.min(1.5, spin / LOOP_SPEED.nominal),
            gain: spin < LOOP_SPEED.quiet ? 0 : Math.min(0.5, 0.15 + spin / 30),
          });
        }
      },
      metrics() {
        const drops = orbits.drops;
        return {
          drops: drops.length,
          orbitsLast: drops[drops.length - 1] ?? 0,
          orbitsLeast: drops.length === 0 ? 0 : Math.min(...drops),
          orbits: drops,
        };
      },
    };
  },
};
