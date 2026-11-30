import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { CylinderGeometry, Group, Mesh, Quaternion, TorusGeometry, Vector3 } from "three";
import { MARBLE, SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition } from "../../types";

const layout = stageLayout("M27");
const up = new Vector3(0, 1, 0);
const start = new Vector3().copy(layout.entry.position);
const finish = new Vector3().copy(layout.exit.position);
const axis = finish.clone().sub(start).normalize();
const centre = start.clone().lerp(finish, 0.5);
const drumFrame = new Quaternion().setFromUnitVectors(up, axis);
const DRUM_SPEED = 0.2;
const ROLLER_RADIUS = 0.035;
const FEED_SPEED = 0.45;

// Horizontal standard-rail tangents at both ports. Two bends form the internal maze.
export const path = Array.from({ length: 41 }, (_, i) => {
  const t = i / 40;
  const u = Math.min(1, t / 0.88);
  const blend = u * u * (3 - 2 * u);
  return new Vector3(
    start.x + (finish.x - start.x) * blend + 0.055 * Math.sin(4 * Math.PI * u) * Math.sin(Math.PI * u) ** 2,
    start.y + (finish.y - start.y) * blend,
    start.z + (finish.z - start.z) * t,
  );
});

/** M27; spec section 5, R01, R07, R10, R14, R16, R17, R28, R30. */
export const stage: StageDefinition = {
  id: "M27",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: 3.25, y: 4.55, z: -0.3 }, yaw: Math.PI / 2 },
  sound: { pass: { preset: "clank", pitch: 1.7, gain: 0.35 } },
  create(ctx) {
    const steel = ctx.rt.materials.get("steel");
    const brass = ctx.rt.materials.get("brass");
    ctx.root.add(railMesh(path, steel));
    const drum = new Group();
    drum.name = "M27 open rotating drum";
    drum.position.copy(centre);
    drum.quaternion.copy(drumFrame);
    ctx.root.add(drum);
    for (const y of [-0.58, 0, 0.58]) {
      const hoop = new Mesh(new TorusGeometry(0.22, 0.007, 6, 40), brass);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = y;
      hoop.castShadow = true;
      drum.add(hoop);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rib = new Mesh(new CylinderGeometry(0.004, 0.004, 1.16, 6), steel);
      rib.position.set(0.22 * Math.cos(a), 0, 0.22 * Math.sin(a));
      rib.castShadow = true;
      drum.add(rib);
    }

    // The paired rollers are the internal baffles: their curved faces confine the ball,
    // and contact friction transfers motor torque. No forces or poses are applied to marbles.
    const rollers: { position: Vector3; normal: Vector3; sign: number; mesh: Mesh }[] = [];
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i] as Vector3;
      const b = path[i + 1] as Vector3;
      const tangent = b.clone().sub(a).normalize();
      const side = new Vector3().crossVectors(up, tangent).normalize();
      const normal = new Vector3().crossVectors(tangent, side).normalize();
      for (const sign of [-1, 1]) {
        const position = a.clone().lerp(b, 0.5).addScaledVector(side, sign * (ROLLER_RADIUS + MARBLE.radius - 0.0003));
        const mesh = new Mesh(new CylinderGeometry(ROLLER_RADIUS, ROLLER_RADIUS, 0.045, 16), brass);
        mesh.position.copy(position);
        mesh.quaternion.setFromUnitVectors(up, normal);
        mesh.castShadow = true;
        ctx.root.add(mesh);
        rollers.push({ position, normal, sign, mesh });
      }
    }
    let angle = 0;
    let cage: RAPIER.RigidBody;
    const bodies: RAPIER.RigidBody[] = [];
    return {
      build(world) {
        addRail(ctx.rapier, world, path);
        bodies.length = 0;
        for (const roller of rollers) {
          const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicVelocityBased()
            .setTranslation(roller.position.x, roller.position.y, roller.position.z)
            .setRotation(new Quaternion().setFromUnitVectors(up, roller.normal)));
          world.createCollider(ctx.rapier.ColliderDesc.cylinder(0.0225, ROLLER_RADIUS)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
          body.setAngvel(roller.normal.clone().multiplyScalar(roller.sign * FEED_SPEED / ROLLER_RADIUS), true);
          bodies.push(body);
        }
        cage = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicVelocityBased()
          .setTranslation(centre.x, centre.y, centre.z).setRotation(drumFrame));
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          world.createCollider(ctx.rapier.ColliderDesc.capsule(0.58, 0.004)
            .setTranslation(0.22 * Math.cos(a), 0, 0.22 * Math.sin(a))
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), cage);
        }
        cage.setAngvel(axis.clone().multiplyScalar(DRUM_SPEED), true);
      },
      reset() { angle = 0; },
      step(dt) { angle += DRUM_SPEED * dt; },
      sync() {
        drum.quaternion.copy(cage.rotation());
        rollers.forEach((r, i) => r.mesh.quaternion.copy((bodies[i] as RAPIER.RigidBody).rotation()));
      },
      metrics: () => ({ drumAngle: angle, angularSpeed: DRUM_SPEED, feedSpeed: FEED_SPEED }),
    };
  },
};
