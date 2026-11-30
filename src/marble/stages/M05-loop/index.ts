import type { RigidBody } from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Mesh, Vector3 } from "three";
import { SURFACE } from "../../constants";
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
    // Interlock the inlet with the carrier's return stroke so a following marble
    // cannot enter the loop while its pusher is serving the previous passenger.
    const gatePosition = new Vector3().copy(layout.entry.position).add(new Vector3(0, 0, 0.055));
    const gateMesh = new Mesh(new BoxGeometry(0.05, 0.05, 0.006), brass);
    gateMesh.castShadow = true;
    ctx.root.add(gateMesh);
    const lugMesh = new Mesh(new BoxGeometry(2 * LUG_HALF_THICKNESS, 0.05, 0.05), brass);
    lugMesh.castShadow = true;
    ctx.root.add(lugMesh);
    let lug: RigidBody;
    let gate: RigidBody;
    let travel = 0;
    let phase: "idle" | "engage" | "drive" | "return" = "idle";
    let elapsed = 0;
    let marbleId = -1;
    const returnStart = new Vector3();
    const reset = (): void => { travel = 0; phase = "idle"; elapsed = 0; marbleId = -1; };
    return {
      build(world) {
        reset();
        lug = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(PARK.x, PARK.y, PARK.z).setRotation(SEGMENTS[0]!.rotation));
        lug.setAdditionalSolverIterations(4);
        world.createCollider(ctx.rapier.ColliderDesc.cuboid(LUG_HALF_THICKNESS, 0.025, 0.025)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), lug);
        gate = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(gatePosition.x, gatePosition.y + 0.08, gatePosition.z));
        world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.025, 0.025, 0.003)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), gate);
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
        lugMesh.position.copy(PARK);
        lugMesh.quaternion.copy(SEGMENTS[0]!.rotation);
        gateMesh.position.copy(gate.translation());
      },
      reset,
      step(dt) {
        const open = phase === "idle" || phase === "engage" || (phase === "drive" && travel < 0.12);
        gate.setNextKinematicTranslation({ x: gatePosition.x, y: gatePosition.y + (open ? 0.08 : 0), z: gatePosition.z });
        if (phase === "idle") {
          const incoming = ctx.marbles().find(({ body }) => {
            const p = body.translation();
            return p.z > 0.025 && p.z < 0.12 && Math.abs(p.x - layout.entry.position.x) < 0.03 && Math.abs(p.y - layout.entry.position.y) < 0.05;
          });
          if (!incoming) return;
          marbleId = incoming.id;
          phase = "engage";
          elapsed = 0;
        }
        if (phase === "engage") {
          elapsed = Math.min(0.1, elapsed + dt);
          lug.setNextKinematicTranslation(PARK.clone().lerp(along(0).position, elapsed / 0.1));
          if (elapsed >= 0.1) phase = "drive";
        } else if (phase === "drive") {
          const marble = ctx.marbles().find(m => m.id === marbleId);
          const sensed = marble ? project(marble.body.translation()) : null;
          if (!marble || (sensed && sensed.distance > TRACK_LENGTH + 0.025)) {
            returnStart.copy(lug.translation());
            phase = "return";
            elapsed = 0;
          } else if (sensed) {
            const speed = travel > TRACK_LENGTH - 0.25 ? 0.55 : 1.5;
            const velocity = new Vector3().copy(marble.body.linvel());
            const predicted = Math.max(0, velocity.dot(sensed.direction)) * dt;
            // The sensor limits the carrier motor; all forces on the marble still come from contact.
            travel = Math.min(travel + speed * dt, sensed.distance - Math.max(0.002, 0.006 - predicted));
            const pose = along(travel);
            lug.setNextKinematicTranslation(pose.position);
            lug.setNextKinematicRotation(pose.rotation);
          }
        } else if (phase === "return") {
          elapsed = Math.min(RETURN_SECONDS, elapsed + dt);
          const t = elapsed / RETURN_SECONDS;
          // The return stroke swings above and behind the marble track before parking over the entry.
          const p = returnStart.clone().multiplyScalar((1 - t) ** 3)
            .addScaledVector(new Vector3(3.2, 9.2, 1.3), 3 * (1 - t) ** 2 * t)
            .addScaledVector(new Vector3(1.8, 9.2, 1.3), 3 * (1 - t) * t * t)
            .addScaledVector(PARK, t ** 3);
          lug.setNextKinematicTranslation(p);
          lug.setNextKinematicRotation(SEGMENTS[0]!.rotation);
          if (elapsed >= RETURN_SECONDS) reset();
        }
      },
      sync() {
        gateMesh.position.copy(gate.translation());
        lugMesh.position.copy(lug.translation());
        lugMesh.quaternion.copy(lug.rotation());
      },
      metrics: () => ({ lugTravel: travel, motorRunning: phase !== "idle" }),
    };
  },
};
