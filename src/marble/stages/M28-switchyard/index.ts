import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Group, Quaternion, Vector3 } from "three";
import { SURFACE } from "../../constants";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition } from "../../types";
import { layout, lengths, pose, SPEED, tracks } from "./track";

const FORWARD = new Vector3(0, 0, 1);
const RECEIVER = 0.06;

/** A four-shuttle railway: only the motorised retaining shoes touch/drive the marbles. */
export const stage: StageDefinition = {
  id: "M28",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: 3.3, y: 3.55, z: 0.8 }, yaw: Math.PI / 2 },
  sound: { pass: { preset: "clank", pitch: 1.65, gain: 0.35 } },
  create(ctx) {
    const steel = ctx.rt.materials.get("steel");
    // The trolley running rails sit below the marble seat between the shared ports.
    // This leaves clearance for both the retaining shoes and the neighbouring branch rails.
    const runningRails = tracks.map((path) => path.filter((p) => p.z > 0.16 && p.z < 1.27)
      .map((p) => p.clone().add(new Vector3(0, -0.06, 0))));
    runningRails.push([new Vector3(2.925, 3.8, 0), new Vector3(2.925, 3.8, 0.035)],
      [new Vector3(1.975, 3, 1.34), new Vector3(1.975, 3, 1.5)]);
    const shoeRail = [new Vector3(0, 0, -0.035), new Vector3(0, 0, 0.035)];
    runningRails.forEach((path) => ctx.root.add(railMesh(path, steel)));
    // The brass points travel with the receiving shuttle; its shoes keep the marble captive
    // while the points select a branch, even when a second marble is immediately behind it.
    const shoes = [
      { size: [0.012, 0.05, 0.08], position: [-0.021, 0.005, 0], material: "brass" },
      { size: [0.012, 0.05, 0.08], position: [0.021, 0.005, 0], material: "brass" },
      { size: [0.042, 0.012, 0.08], position: [0, -0.0205, 0], material: "steel" },
      { size: [0.042, 0.012, 0.08], position: [0, 0.026, 0], material: "glass" },
      { size: [0.042, 0.05, 0.012], position: [0, 0.002, 0.036], material: "brass" },
      { size: [0.042, 0.05, 0.02], position: [0, 0.002, -0.04], material: "brass" },
    ] as const;
    const shuttles = Array.from({ length: layout.capacity }, () => {
      const mesh = new Group();
      mesh.add(railMesh(shoeRail, steel));
      shoes.forEach((shoe) => {
        const m = ctx.rt.materials.mesh(new BoxGeometry(...shoe.size), shoe.material);
        m.position.set(shoe.position[0], shoe.position[1], shoe.position[2]);
        m.castShadow = true;
        m.receiveShadow = true;
        mesh.add(m);
      });
      mesh.visible = false;
      ctx.root.add(mesh);
      return { mesh, body: null as RAPIER.RigidBody | null, colliders: [] as RAPIER.Collider[],
        branch: 0, distance: RECEIVER, receiving: false, active: false };
    });
    let next = 0;
    let routed = [0, 0, 0];
    let completed = 0;
    const counted = new Set<number>();
    const rotation = new Quaternion();

    const receive = (): void => {
      if (shuttles.some((s) => s.receiving || (s.active && s.distance < 0.18))) return;
      const s = shuttles.find((s) => !s.active);
      if (!s) return;
      s.active = true;
      s.receiving = true;
      s.distance = RECEIVER;
      s.branch = next;
      s.body!.setTranslation(pose(next, RECEIVER).point, true);
      s.body!.setNextKinematicTranslation(pose(next, RECEIVER).point);
      s.body!.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      s.body!.setNextKinematicRotation({ x: 0, y: 0, z: 0, w: 1 });
      s.colliders.forEach((c, i) => c.setEnabled(i !== shoes.length - 1));
      s.mesh.visible = true;
    };

    return {
      build(world) {
        runningRails.forEach((path) => addRail(ctx.rapier, world, path));
        for (const s of shuttles) {
          s.body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased());
          s.body.setAdditionalSolverIterations(8);
          addRail(ctx.rapier, world, shoeRail, {}, s.body);
          const railColliders = [s.body.collider(0), s.body.collider(1)];
          s.colliders = shoes.map((shoe) => {
            const [x, y, z] = shoe.size;
            const [px, py, pz] = shoe.position;
            const c = world.createCollider(ctx.rapier.ColliderDesc.cuboid(x / 2, y / 2, z / 2)
              .setTranslation(px, py, pz).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), s.body!);
            c.setEnabled(false);
            return c;
          });
          railColliders.forEach((c) => c.setEnabled(false));
          s.colliders.push(...railColliders);
        }
        receive();
      },
      reset() {
        next = 0;
        routed = [0, 0, 0];
        completed = 0;
        counted.clear();
        for (const s of shuttles) {
          s.active = false;
          s.receiving = false;
          s.mesh.visible = false;
        }
      },
      step(dt) {
        const marbles = ctx.marbles();
        // An id can revisit this stage after going around the full machine.
        for (const m of marbles) {
          const p = m.body.translation();
          if (p.z < -0.1 || p.z > 1.6 || p.y < 2.8 || p.y > 4.05) counted.delete(m.id);
        }
        for (const s of shuttles) {
          if (!s.active) continue;
          if (s.receiving) {
            const m = marbles.find((m) => {
              const p = m.body.translation();
              return !counted.has(m.id) && Math.abs(p.x - 2.925) < 0.013 && Math.abs(p.y - 3.8) < 0.02 && p.z >= 0.065 && p.z < 0.085;
            });
            if (!m) continue;
            counted.add(m.id);
            s.receiving = false;
            s.colliders[shoes.length - 1]!.setEnabled(true);
            routed[s.branch]!++;
            next = (next + 1) % 3;
            ctx.rt.audio.impulse(pose(s.branch, s.distance).point, { preset: "tick", pitch: 0.8 + s.branch * 0.3, gain: 0.3 });
          }
          s.distance += SPEED * Math.min(1, (s.distance - RECEIVER + 0.003) / 0.05) * dt;
          const at = pose(s.branch, s.distance);
          rotation.setFromUnitVectors(FORWARD, at.direction);
          s.body!.setNextKinematicTranslation(at.point);
          s.body!.setNextKinematicRotation(rotation);
          if (s.distance >= lengths[s.branch]!) {
            s.colliders.forEach((c) => c.setEnabled(false));
            s.active = false;
            s.mesh.visible = false;
            completed++;
          }
        }
        receive();
      },
      sync() {
        for (const s of shuttles) {
          if (!s.active) continue;
          s.mesh.position.copy(s.body!.translation());
          s.mesh.quaternion.copy(s.body!.rotation());
        }
      },
      metrics() {
        return { left: routed[0]!, centre: routed[1]!, right: routed[2]!, completed, nextTrack: next };
      },
    };
  },
};
