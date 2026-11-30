import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { CylinderGeometry, Group, SphereGeometry, Vector3 } from "three";
import type { StageContext, Vec3Like } from "../../types";

/** Four rolling fingers implement the centre constraint in closeGrip, leaving the ball free to spin. */
export function createGripView(ctx: StageContext) {
  const root = new Group();
  ctx.root.add(root);
  const fingers = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(([x, y, z]) => {
    const direction = new Vector3(x, y, z).normalize();
    const roller = ctx.rt.materials.mesh(new SphereGeometry(0.003, 10, 8), "steel");
    const arm = ctx.rt.materials.mesh(new CylinderGeometry(0.0015, 0.0015, 1, 6), "brass");
    roller.castShadow = roller.receiveShadow = arm.castShadow = arm.receiveShadow = true;
    arm.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), direction);
    root.add(roller, arm);
    return { direction, roller, arm };
  });
  return {
    sync(body: RAPIER.RigidBody, joint: RAPIER.ImpulseJoint | null, openAnchor: Vec3Like) {
      const closed = joint?.isValid() === true;
      const anchor = closed ? joint.anchor1() : openAnchor;
      const q = body.rotation(), p = body.translation();
      root.position.set(anchor.x, anchor.y, anchor.z).applyQuaternion(q).add(new Vector3(p.x, p.y, p.z));
      root.quaternion.copy(q);
      const radius = closed ? 0.0155 : 0.025;
      for (const { direction, roller, arm } of fingers) {
        roller.position.copy(direction).multiplyScalar(radius);
        arm.position.copy(direction).multiplyScalar((radius + 0.03) / 2);
        arm.scale.y = 0.03 - radius;
      }
    },
  };
}
