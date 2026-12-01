import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Group, Vector3 } from "three";
import type { Mesh } from "three";
import { SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition, StageInstance, Vec3Like } from "../../types";

const plan = stageLayout("M30");
const intake = new Vector3(3.49, 1.87, 1.8);
const bay = (i: number): Vector3 => new Vector3(4.2, 0.55, 0.94 + i * 0.09);
const inlet = [{ x: 3.4, y: 1.9, z: 1.8 }, { x: 3.405, y: 1.9, z: 1.8 },
  { x: 3.46, y: 1.87, z: 1.8 }, { x: 3.51, y: 1.87, z: 1.8 }];
const outlet = [{ x: 4, y: 0.3, z: 0.96 }, { x: 4, y: 0.3, z: 0.6 }];
const speed = 0.6;
/** A returned marble waits behind its carrier door until its three-minute circuit period has elapsed. */
const MIN_LAP_SECONDS = 180;
const carrierParts = [
  { size: [0.076, 0.008, 0.076], at: [0, -0.0165, 0], material: "steel" },
  { size: [0.076, 0.008, 0.076], at: [0, 0.052, 0], material: "glass" },
  { size: [0.008, 0.068, 0.076], at: [0.034, 0.018, 0], material: "glass" },
  { size: [0.076, 0.068, 0.008], at: [0, 0.018, 0.034], material: "glass" },
  { size: [0.008, 0.068, 0.076], at: [-0.034, 0.018, 0], material: "brass" },
  { size: [0.076, 0.068, 0.008], at: [0, 0.018, -0.034], material: "brass" },
] as const;

type Mode = "empty" | "loading" | "lowering" | "queued" | "feeding" | "returning" | "positioning";
interface Carrier {
  body: RAPIER.RigidBody;
  group: Group;
  west: RAPIER.Collider;
  north: RAPIER.Collider;
  westMesh: Mesh;
  northMesh: Mesh;
  mode: Mode;
  time: number;
  from: Vector3;
  position: Vector3;
  marble: number | null;
  arrived: number;
}

/** M30, R01, R07, R10, R14, R16, R17, R22, R28: a physical carrier magazine and return escapement. */
export const stage: StageDefinition = {
  id: "M30",
  entry: plan.entry,
  exit: plan.exit,
  volumes: plan.volumes,
  holdZones: plan.holdZones,
  initialMarbles: Array.from({ length: 11 }, (_, i) => bay(i)),
  plate: { position: { x: 4.45, y: 1.5, z: 1.15 }, yaw: Math.PI / 2 },
  sound: { pass: { preset: "chime", pitch: 0.72, gain: 0.45 } },
  create(ctx): StageInstance {
    const { rapier, rt, root } = ctx;
    root.add(railMesh(inlet, rt.materials.get("steel")), railMesh(outlet, rt.materials.get("steel")));
    const plinth = rt.materials.mesh(new BoxGeometry(0.45, 0.12, 1.2), "wood");
    plinth.position.set(4.2, 0.16, 1.43);
    plinth.castShadow = plinth.receiveShadow = true;
    root.add(plinth);
    // A brass guide frame leaves the clear carriers and all eleven magazine places visible from the ring.
    for (const z of [0.87, 2.01]) {
      const post = rt.materials.mesh(new BoxGeometry(0.018, 0.66, 0.018), "brass");
      post.position.set(4.32, 0.53, z);
      post.castShadow = true;
      root.add(post);
    }

    const visuals = Array.from({ length: 12 }, () => {
      const group = new Group();
      root.add(group);
      const meshes = carrierParts.map(({ size, at, material }) => {
        const mesh = rt.materials.mesh(new BoxGeometry(...size), material);
        mesh.position.set(at[0], at[1], at[2]);
        mesh.castShadow = true;
        group.add(mesh);
        return mesh;
      });
      return { group, meshes };
    });
    let carriers: Carrier[] = [];
    let pin: RAPIER.RigidBody;
    const pinMesh = rt.materials.mesh(new BoxGeometry(0.006, 0.08, 0.07), "brass");
    pinMesh.castShadow = true;
    root.add(pinMesh);
    let time = 0;
    let nextRelease = 0.5;
    const departedAt = new Map<number, number>();
    const departing = new Set<number>();

    const change = (c: Carrier, mode: Mode): void => {
      c.mode = mode;
      c.time = 0;
      c.from.copy(c.position);
    };
    const move = (c: Carrier, target: Vec3Like, t: number): void => {
      const s = Math.min(1, t);
      c.position.copy(c.from).lerp(new Vector3(target.x, target.y, target.z), s * s * (3 - 2 * s));
    };
    const door = (c: Carrier, side: "west" | "north", open: boolean): void => {
      const y = open ? -0.12 : 0.018;
      const mesh = side === "west" ? c.westMesh : c.northMesh;
      if (mesh.position.y === y) return;
      const p = side === "west" ? { x: -0.034, y, z: 0 } : { x: 0, y, z: -0.034 };
      c[side].setTranslationWrtParent(p);
      mesh.position.copy(p);
    };

    return {
      build(world) {
        time = 0;
        nextRelease = 0.5;
        departedAt.clear();
        departing.clear();
        addRail(rapier, world, inlet);
        addRail(rapier, world, outlet);
        pin = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(3.445, 1.88, 1.8));
        pinMesh.position.set(3.445, 1.88, 1.8);
        world.createCollider(rapier.ColliderDesc.cuboid(0.003, 0.04, 0.035)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), pin);
        carriers = visuals.map(({ group, meshes }, i) => {
          const position = i < 11 ? bay(i) : intake.clone();
          const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased()
            .setTranslation(position.x, position.y, position.z));
          const colliders = carrierParts.map(({ size, at }, j) => {
            meshes[j].position.set(at[0], at[1], at[2]);
            return world.createCollider(rapier.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2)
              .setTranslation(at[0], at[1], at[2]).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
          });
          group.position.copy(position);
          return { body, group, position, from: position.clone(), west: colliders[4], north: colliders[5],
            westMesh: meshes[4], northMesh: meshes[5], mode: i < 11 ? "queued" : "loading",
            time: 0, marble: null, arrived: -100 + i };
        });
      },
      step(dt) {
        time += dt;
        const handles = ctx.marbles();
        for (const { id, body } of handles) {
          if (!departing.has(id)) continue;
          const p = body.translation();
          if (p.z < plan.exit.position.z && Math.abs(p.x - plan.exit.position.x) < 0.04 &&
            Math.abs(p.y - plan.exit.position.y) < 0.05) {
            departedAt.set(id, time);
            departing.delete(id);
          }
        }
        for (const c of carriers) {
          if (c.mode === "queued" && c.marble === null && c.arrived < 0) {
            c.marble = handles.find(({ body }) => c.position.distanceTo(new Vector3().copy(body.translation())) < 0.02)?.id ?? null;
          }
        }
        const loading = carriers.find((c) => c.mode === "loading");
        const gateOpen = loading !== undefined;
        const gateY = gateOpen ? 1.75 : 1.88;
        if (pinMesh.position.y !== gateY) {
          pin.setNextKinematicTranslation({ x: 3.445, y: gateY, z: 1.8 });
          pinMesh.position.set(3.445, gateY, 1.8);
        }
        if (loading) {
          const incoming = handles.find(({ body, id }) => {
            const p = body.translation();
            return !carriers.some((c) => c.marble === id) && p.x > 3.49 && p.x < 3.525 &&
              Math.abs(p.y - intake.y) < 0.035 && Math.abs(p.z - 1.8) < 0.025;
          });
          if (incoming) {
            loading.marble = incoming.id;
            loading.arrived = time;
            change(loading, "lowering");
          }
        }
        // Keep five-second startup spacing. Once circulating, paired returns can drain at two-second spacing.
        const queued = carriers.filter((c) => c.mode === "queued").sort((a, b) => a.arrived - b.arrived);
        const feedDuration = queued.length ? 0.9 + (bay(carriers.indexOf(queued[0])).z - 0.68) / speed : 0;
        const first = queued[0];
        const lapReady = first?.marble == null || time >= (departedAt.get(first.marble) ?? -Infinity) + MIN_LAP_SECONDS;
        if (queued.length && lapReady && time >= 0.5 && time + feedDuration >= nextRelease) {
          change(queued[0], "feeding");
          if (queued[0].marble !== null) departing.add(queued[0].marble);
          const startup = queued.some((c) => c.arrived < 0);
          nextRelease = time + feedDuration + (startup ? 5 : 2);
        }
        if (!carriers.some((c) => c.mode === "loading" || c.mode === "positioning")) {
          const empty = carriers.find((c) => c.mode === "empty");
          if (empty) change(empty, "positioning");
        }
        carriers.forEach((c, i) => {
          const { x, y, z } = c.position;
          c.time += dt;
          door(c, "west", c.mode === "loading");
          door(c, "north", (c.mode === "feeding" && c.time >= 0.9 && c.position.z <= 0.96) ||
            (c.mode === "returning" && c.time < 0.25));
          if (c.mode === "lowering") {
            if (c.time <= 0.3) move(c, { x: intake.x, y: 2.02, z: intake.z }, c.time / 0.3);
            else if (c.time <= 0.6) {
              c.position.set(intake.x + 0.31 * (c.time - 0.3) / 0.3, 2.02, intake.z);
            } else {
              c.from.set(3.8, 2.02, intake.z);
              move(c, bay(i), (c.time - 0.6) / 1.2);
              if (c.time >= 1.8) change(c, "queued");
            }
          } else if (c.mode === "feeding") {
            if (c.time <= 0.4) move(c, { x: 4, y: 0.55, z: c.from.z }, c.time / 0.4);
            else if (c.time <= 0.9) {
              c.from.set(4, 0.55, bay(i).z);
              move(c, { x: 4, y: 0.3, z: bay(i).z }, (c.time - 0.4) / 0.5);
            }
            else {
              c.position.set(4, 0.3, bay(i).z - speed * (c.time - 0.9));
              if (c.position.z <= 0.62) change(c, "returning");
            }
          } else if (c.mode === "returning") {
            if (c.time <= 0.25) c.position.copy(c.from);
            else if (c.time <= 0.55) move(c, { x: 4, y: 0.18, z: 0.62 }, (c.time - 0.25) / 0.3);
            else if (c.time <= 0.95) {
              c.from.set(4, 0.18, 0.62);
              move(c, { x: 4.4, y: 0.18, z: 0.62 }, (c.time - 0.55) / 0.4);
            } else if (c.time <= 1.95) {
              c.from.set(4.4, 0.18, 0.62);
              move(c, { x: 4.4, y: 0.75, z: bay(i).z }, c.time - 0.95);
            } else {
              c.from.set(4.4, 0.75, bay(i).z);
              move(c, bay(i), (c.time - 1.95) / 0.5);
              if (c.time >= 2.45) {
                c.marble = null;
                change(c, "empty");
              }
            }
          } else if (c.mode === "positioning") {
            if (c.time <= 0.5) move(c, { x: 3.65, y: 0.8, z: bay(i).z }, c.time / 0.5);
            else if (c.time <= 1.3) {
              c.from.set(3.65, 0.8, bay(i).z);
              move(c, { x: 3.65, y: 2.02, z: intake.z }, (c.time - 0.5) / 0.8);
            } else if (c.time <= 1.5) c.position.set(3.65 - 0.16 * (c.time - 1.3) / 0.2, 2.02, intake.z);
            else {
              c.from.set(intake.x, 2.02, intake.z);
              move(c, intake, (c.time - 1.5) / 0.3);
              if (c.time >= 1.8) change(c, "loading");
            }
          }
          if (c.position.x !== x || c.position.y !== y || c.position.z !== z) {
            c.body.setNextKinematicTranslation(c.position);
          }
        });
      },
      sync() {
        for (const c of carriers) c.group.position.copy(c.body.translation());
      },
      metrics: () => ({ lapsCompleted: ctx.laps(), queued: carriers.filter((c) => c.mode === "queued").length }),
    };
  },
};
