import type { RigidBody } from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Mesh, Vector3 } from "three";
import { MARBLE_COUNT, SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail } from "../../rail";
import type { StageDefinition } from "../../types";
import { along, project, SEGMENTS, TRACK_LENGTH } from "./track";
import { railGeometries } from "./rails";

const layout = stageLayout("M05");
const LUG_HALF_THICKNESS = 0.003;
const RETURN_SECONDS = 0.8;
const PARK = new Vector3().copy(layout.entry.position).add(new Vector3(0, 0.08, 0));

/** M05, section 5; R01, R07, R10, R14, R16, R17, R28, R30. */
export const stage: StageDefinition = {
  id: "M05",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: 3.2, y: 8.9, z: 1.3 }, yaw: Math.PI / 4 },
  sound: { pass: { preset: "chime", pitch: 1.5, gain: 0.4 } },
  create(ctx) {
    const steel = ctx.rt.materials.get("steel");
    const brass = ctx.rt.materials.get("brass");
    const rails = railGeometries();
    rails.forEach((geometry, i) => {
      const mesh = new Mesh(geometry, i < 2 ? steel : brass);
      mesh.castShadow = true;
      ctx.root.add(mesh);
    });
    // One physical carrier per circulating marble lets the next passenger enter
    // while an earlier carrier is returning above the track.
    const carriers = Array.from({ length: MARBLE_COUNT }, (_, i) => {
      const mesh = new Mesh(new BoxGeometry(2 * LUG_HALF_THICKNESS, 0.05, 0.05), brass);
      mesh.name = `M05 pusher ${i + 1}`;
      mesh.castShadow = true;
      ctx.root.add(mesh);
      return { mesh, body: undefined as RigidBody | undefined, travel: 0,
        phase: "idle" as "idle" | "engage" | "drive" | "return", elapsed: 0, marbleId: -1,
        park: PARK.clone().add(new Vector3(0, i * 0.006, 0)), returnStart: new Vector3() };
    });
    const reset = (): void => {
      for (const c of carriers) {
        c.travel = 0; c.phase = "idle"; c.elapsed = 0; c.marbleId = -1;
      }
    };
    return {
      build(world) {
        reset();
        for (const c of carriers) {
          c.body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased()
            .setTranslation(c.park.x, c.park.y, c.park.z).setRotation(SEGMENTS[0]!.rotation));
          c.body.setAdditionalSolverIterations(4);
          world.createCollider(ctx.rapier.ColliderDesc.cuboid(LUG_HALF_THICKNESS, 0.025, 0.025)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), c.body);
          c.mesh.position.copy(c.park);
          c.mesh.quaternion.copy(SEGMENTS[0]!.rotation);
        }
        const fixed = world.createRigidBody(ctx.rapier.RigidBodyDesc.fixed());
        for (const geometry of rails) {
          const vertices = new Float32Array(geometry.getAttribute("position").array);
          const indices = new Uint32Array(geometry.index!.array);
          world.createCollider(ctx.rapier.ColliderDesc.trimesh(vertices, indices)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), fixed);
        }
        // Exact standard cross-sections at the two horizontal handoffs.
        addRail(ctx.rapier, world, [SEGMENTS[0]!.a, SEGMENTS[0]!.b], {}, fixed);
        addRail(ctx.rapier, world, [SEGMENTS.at(-1)!.a, SEGMENTS.at(-1)!.b], {}, fixed);
      },
      reset,
      step(dt) {
        const marbles = ctx.marbles();
        for (const incoming of marbles) {
          const p = incoming.body.translation();
          if (p.z <= 0.025 || p.z >= 0.12 || Math.abs(p.x - layout.entry.position.x) >= 0.03
            || Math.abs(p.y - layout.entry.position.y) >= 0.05
            || carriers.some(c => c.marbleId === incoming.id)) continue;
          const c = carriers.find(c => c.phase === "idle");
          if (c) { c.marbleId = incoming.id; c.phase = "engage"; c.elapsed = 0; }
        }
        for (const c of carriers) {
          if (c.phase === "idle") continue;
          const lug = c.body!;
          if (c.phase === "engage") {
            c.elapsed = Math.min(0.1, c.elapsed + dt);
            lug.setNextKinematicTranslation(c.park.clone().lerp(along(0).position, c.elapsed / 0.1));
            if (c.elapsed >= 0.1) c.phase = "drive";
          } else if (c.phase === "drive") {
            const marble = marbles.find(m => m.id === c.marbleId);
            const sensed = marble ? project(marble.body.translation()) : null;
            if (!marble || (sensed && sensed.distance > TRACK_LENGTH + 0.025)) {
              c.returnStart.copy(lug.translation());
              c.phase = "return";
              c.elapsed = 0;
            } else if (sensed) {
              const speed = c.travel > TRACK_LENGTH - 0.25 ? 0.55 : 1.5;
              const velocity = new Vector3().copy(marble.body.linvel());
              const predicted = Math.max(0, velocity.dot(sensed.direction)) * dt;
              // The sensor limits the carrier motor; all forces on the marble still come from contact.
              c.travel = Math.min(c.travel + speed * dt, sensed.distance - Math.max(0.002, 0.006 - predicted));
              const pose = along(c.travel);
              lug.setNextKinematicTranslation(pose.position);
              lug.setNextKinematicRotation(pose.rotation);
            }
          } else if (c.phase === "return") {
            c.elapsed = Math.min(RETURN_SECONDS, c.elapsed + dt);
            const t = c.elapsed / RETURN_SECONDS;
            // The return stroke swings above and behind the marble track before parking over the entry.
            const p = c.returnStart.clone().multiplyScalar((1 - t) ** 3)
              .addScaledVector(new Vector3(3.2, 9.2, 1.3), 3 * (1 - t) ** 2 * t)
              .addScaledVector(new Vector3(1.8, 9.2, 1.3), 3 * (1 - t) * t * t)
              .addScaledVector(c.park, t ** 3);
            lug.setNextKinematicTranslation(p);
            lug.setNextKinematicRotation(SEGMENTS[0]!.rotation);
            if (c.elapsed >= RETURN_SECONDS) {
              c.travel = 0; c.phase = "idle"; c.elapsed = 0; c.marbleId = -1;
            }
          }
        }
      },
      sync() {
        for (const c of carriers) {
          c.mesh.position.copy(c.body!.translation());
          c.mesh.quaternion.copy(c.body!.rotation());
        }
      },
      metrics: () => ({ lugTravel: Math.max(...carriers.map(c => c.travel)),
        motorRunning: carriers.some(c => c.phase !== "idle") }),
    };
  },
};
