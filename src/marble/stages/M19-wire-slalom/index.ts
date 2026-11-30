import type { RigidBody } from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, SphereGeometry, Vector3 } from "three";
import { SURFACE } from "../../constants";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition } from "../../types";
import { banks, layout, path, rollers } from "./track";

const ROLLER_RADIUS = 0.022;
const ROLLER_SPEED = 0.8;

/** M19; section 5, R01, R07, R10, R14, R16, R17, R28, R30. */
export const stage: StageDefinition = {
  id: "M19",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: -4.35, y: 4.12, z: 0.8 }, yaw: -Math.PI / 2 },
  sound: { pass: { preset: "chime", pitch: 1.9, gain: 0.45 } },
  create(ctx) {
    const steel = ctx.rt.materials.get("steel");
    const brass = ctx.rt.materials.get("brass");
    const rail = railMesh(path, steel, { bank: banks });
    rail.name = "Four banked wire turns";
    ctx.root.add(rail);
    // Paired driven brake rollers absorb the descent's energy through contact friction.
    // They constrain speed without applying forces or poses directly to a marble.
    const wheels = new InstancedMesh(new SphereGeometry(ROLLER_RADIUS, 10, 8), brass, rollers.length);
    wheels.name = "Speed regulating rollers";
    wheels.castShadow = true;
    const marks = new InstancedMesh(new BoxGeometry(0.004, 0.045, 0.004), steel, rollers.length);
    marks.castShadow = true;
    ctx.root.add(wheels, marks);
    const matrix = new Matrix4();
    const unit = new Vector3(1, 1, 1);
    const identity = new Quaternion();
    rollers.forEach((roller, i) => {
      matrix.compose(roller.position, identity, unit);
      wheels.setMatrixAt(i, matrix);
      marks.setMatrixAt(i, matrix);
    });
    wheels.instanceMatrix.needsUpdate = true;
    marks.instanceMatrix.needsUpdate = true;
    // The centres stay fixed; the rotating stripes must not retain stale instance bounds.
    wheels.frustumCulled = false;
    marks.frustumCulled = false;
    const bodies: RigidBody[] = [];
    const base = new Mesh(new BoxGeometry(1.42, 0.045, 1.4), ctx.rt.materials.get("wood"));
    base.name = "Slalom support";
    base.position.set(-3.75, 3.04, 0.75);
    base.castShadow = true;
    base.receiveShadow = true;
    ctx.root.add(base);
    return {
      build(world) {
        addRail(ctx.rapier, world, path, { bank: banks });
        bodies.length = 0;
        for (const roller of rollers) {
          const p = roller.position;
          const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicVelocityBased().setTranslation(p.x, p.y, p.z));
          world.createCollider(ctx.rapier.ColliderDesc.ball(ROLLER_RADIUS)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
          body.setAngvel(roller.axis.clone().multiplyScalar(ROLLER_SPEED / ROLLER_RADIUS), true);
          bodies.push(body);
        }
      },
      step() {},
      sync() {
        bodies.forEach((body, i) => {
          const p = body.translation();
          const q = body.rotation();
          matrix.compose(new Vector3(p.x, p.y, p.z), new Quaternion(q.x, q.y, q.z, q.w), unit);
          wheels.setMatrixAt(i, matrix);
          marks.setMatrixAt(i, matrix);
        });
        wheels.instanceMatrix.needsUpdate = true;
        marks.instanceMatrix.needsUpdate = true;
      },
      metrics: () => ({ bankedTurns: 4, passes: ctx.passCount("M19") }),
    };
  },
};
