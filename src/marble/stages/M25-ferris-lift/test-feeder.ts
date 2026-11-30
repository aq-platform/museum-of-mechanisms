import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { MARBLE, MAGAZINE_MARBLES, SURFACE } from "../../constants";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition, StageInstance, Vec3Like } from "../../types";
import { ENTRY, EXIT } from "./geometry";

/**
 * Test-only: a stand-in for everything round M25. Only M30 may start with marbles in it, so this takes its id: a magazine of
 * eleven marbles on a short sloping rail ending at M25's entry port, each held by its own pin and let go `interval` seconds
 * after the one before, and a catcher that takes marbles from M25's exit port and holds them. With the interval at 2 s it is
 * M25's worst case: one marble after another as fast as the layout allows.
 */

const RELEASE_AT = 0.5;
const PIN_DROP = 0.05;
const MAGAZINE = { lead: 0.5, spacing: 0.06, slope: (1.8 * Math.PI) / 180 } as const;
const CATCHER = { length: 0.9, slope: (1.5 * Math.PI) / 180 } as const;

const at = (x: number, y: number, z: number): Vec3Like => ({ x, y, z });

/** Advance rear release pins by their extra free-roll time to preserve spacing at the entry port. */
export function feederStage(interval: number, releaseAdvances: readonly number[] = []): StageDefinition {
  const rise = Math.tan(MAGAZINE.slope);
  const start = at(ENTRY.position.x - MAGAZINE.lead - (MAGAZINE_MARBLES - 1) * MAGAZINE.spacing - 0.05, 0, ENTRY.position.z);
  const feeder = [at(start.x, ENTRY.position.y - rise * start.x, ENTRY.position.z), ENTRY.position];
  const slots = Array.from({ length: MAGAZINE_MARBLES }, (_, j) => {
    const x = ENTRY.position.x - MAGAZINE.lead - j * MAGAZINE.spacing;
    return at(x, ENTRY.position.y - rise * x, ENTRY.position.z);
  });
  const catcher = [EXIT.position, at(EXIT.position.x + CATCHER.length, EXIT.position.y - Math.tan(CATCHER.slope) * CATCHER.length, EXIT.position.z)];
  const stopX = (catcher[1] as Vec3Like).x;

  const zone = (a: Vec3Like, b: Vec3Like) => ({
    min: { x: Math.min(a.x, b.x) - 0.1, y: Math.min(a.y, b.y) - 0.2, z: Math.min(a.z, b.z) - 0.1 },
    max: { x: Math.max(a.x, b.x) + 0.1, y: Math.max(a.y, b.y) + 0.2, z: Math.max(a.z, b.z) + 0.1 },
  });
  const boxes = [zone(feeder[0] as Vec3Like, ENTRY.position), zone(catcher[0] as Vec3Like, catcher[1] as Vec3Like)];

  return {
    id: "M30",
    entry: { position: slots[0] as Vec3Like, heading: 0 },
    exit: ENTRY,
    volumes: boxes,
    holdZones: boxes,
    initialMarbles: slots,
    plate: { position: at(-1, 3, -4.5), yaw: 0 },
    sound: { pass: { preset: "tick" } },
    create(ctx): StageInstance {
      ctx.root.add(railMesh(feeder, ctx.rt.materials.get("steel")), railMesh(catcher, ctx.rt.materials.get("steel")));
      let pins: RAPIER.RigidBody[] = [];
      let time = 0;
      return {
        build(world) {
          addRail(ctx.rapier, world, feeder);
          addRail(ctx.rapier, world, catcher);
          const bar = (x: number, y: number, z: number): RAPIER.RigidBody => {
            const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z));
            world.createCollider(
              ctx.rapier.ColliderDesc.cuboid(0.003, 0.02, 0.003).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution),
              body,
            );
            return body;
          };
          pins = slots.map((s) => bar(s.x + MARBLE.radius + 0.0035, s.y - 0.004, s.z));
          bar(stopX + MARBLE.radius + 0.0035 + 0.01, (catcher[1] as Vec3Like).y - 0.004, EXIT.position.z);
        },
        reset() {
          time = 0;
        },
        step(dt) {
          time += dt;
          slots.forEach((s, j) => {
            const release = RELEASE_AT + j * interval - (releaseAdvances[j] ?? 0);
            if (time >= release && time < release + dt * 1.5) {
              pins[j]?.setNextKinematicTranslation({ x: s.x + MARBLE.radius + 0.0035, y: s.y - 0.004 - PIN_DROP, z: s.z });
            }
          });
        },
      };
    },
  };
}
