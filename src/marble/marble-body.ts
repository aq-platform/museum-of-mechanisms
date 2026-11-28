import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import type { Vec3Like } from "../audio/types";
import { MARBLE, SURFACE } from "./constants";
import type { Rapier } from "./types";

/** A steel marble: fixed radius, density, restitution and friction, with continuous collision detection on and never asleep. */
export function createMarbleBody(rapier: Rapier, world: RAPIER.World, position: Vec3Like): RAPIER.RigidBody {
  const body = world.createRigidBody(
    rapier.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z).setCcdEnabled(true).setCanSleep(false),
  );
  world.createCollider(
    rapier.ColliderDesc.ball(MARBLE.radius)
      .setDensity(MARBLE.density)
      .setFriction(SURFACE.friction)
      .setRestitution(SURFACE.restitution),
    body,
  );
  return body;
}
