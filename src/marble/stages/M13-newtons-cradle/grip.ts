import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { Quaternion, Vector3 } from "three";
import type { Rapier } from "../../types";

/** The closed cup's rolling grip: constrain the ball centre without locking its spin.
 * Use the existing contact pose as the anchor, so closing the grip does not move the marble.
 */
export function closeGrip(r: Rapier, world: RAPIER.World, cup: RAPIER.RigidBody, marble: RAPIER.RigidBody): RAPIER.ImpulseJoint {
  const a = cup.translation(), b = marble.translation(), q = cup.rotation();
  const anchor = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z)
    .applyQuaternion(new Quaternion(q.x, q.y, q.z, q.w).invert());
  const joint = world.createImpulseJoint(r.JointData.spherical(anchor, { x: 0, y: 0, z: 0 }), cup, marble, true);
  // The joint replaces the closed rolling fingers' contact constraints, avoiding duplicate constraints.
  // Collisions with rails, the cradle and other marbles remain active.
  joint.setContactsEnabled(false);
  return joint;
}
