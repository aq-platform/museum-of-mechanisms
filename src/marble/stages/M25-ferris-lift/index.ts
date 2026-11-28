import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import type { Metrics } from "../../../core/registry";
import { SURFACE } from "../../constants";
import { addRail } from "../../rail";
import type { StageContext, StageDefinition, StageInstance } from "../../types";
import { LiftController } from "./controller";
import {
  CRADLE_PATH,
  ENTRY,
  EXIT,
  GATE_OPEN_OFFSET,
  GATE_POSE,
  GONDOLAS,
  PIN,
  PITCH,
  VOLUMES,
  cradleParts,
  cradlePose,
  entryTrack,
  exitTrack,
  stopPose,
  walls,
} from "./geometry";
import type { Piece, Pose } from "./geometry";
import { createView } from "./view";

/**
 * M25, the Ferris lift (spec section 5): a wheel of four gondolas carries marbles up 2 m and tips them out at the top. A marble
 * rolls down the entry rail to a gate; when the cradle at the bottom of the wheel is ready the gate lifts and the marble rolls
 * in against the cradle's stop. The wheel turns a quarter at a time, carrying every cradle level on its pivot, and when a
 * cradle reaches the top it tips, its stop lifts, and the marble rolls out onto the exit rail. Marbles move only by gravity and
 * by the cradles under them.
 */

const PLATE = { position: { x: 0.75, y: 3.3, z: -1.52 }, yaw: 0 } as const;

/** A fixed or kinematic box that a marble can touch, with the surface the standard rail has. */
function solid(rapier: StageContext["rapier"], world: RAPIER.World, piece: Piece, body: RAPIER.RigidBody): void {
  const { position: p, rotation: q, half } = piece;
  world.createCollider(
    rapier.ColliderDesc.cuboid(half.x, half.y, half.z)
      .setTranslation(p.x, p.y, p.z)
      .setRotation(q)
      .setFriction(SURFACE.friction)
      .setRestitution(SURFACE.restitution),
    body,
  );
}

function create(ctx: StageContext): StageInstance {
  const { rapier } = ctx;
  const control = new LiftController();
  const view = createView(ctx, control);
  let cradles: RAPIER.RigidBody[] = [];
  let stops: RAPIER.RigidBody[] = [];
  let gate: RAPIER.RigidBody | null = null;

  const place = (body: RAPIER.RigidBody, pose: Pose, next: boolean): void => {
    const { position: p, rotation: q } = pose;
    if (next) {
      body.setNextKinematicTranslation(p);
      body.setNextKinematicRotation(q);
    } else {
      body.setTranslation(p, true);
      body.setRotation(q, true);
    }
  };

  const kinematic = (world: RAPIER.World, pose: Pose): RAPIER.RigidBody => {
    const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased());
    place(body, pose, false);
    return body;
  };

  /** A bar across the rail that stops a marble. */
  const bar = (world: RAPIER.World, pose: Pose): RAPIER.RigidBody => {
    const body = kinematic(world, pose);
    world.createCollider(
      rapier.ColliderDesc.cuboid(PIN.half.x, PIN.half.y, PIN.half.z).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution),
      body,
    );
    return body;
  };

  /** Moves every kinematic part to where the controller says it is (`next`: by the end of the coming step). */
  const pose = (next: boolean): void => {
    for (let i = 0; i < GONDOLAS; i++) {
      const cradle = cradlePose(control.phi(i), control.tips[i] as number);
      place(cradles[i] as RAPIER.RigidBody, cradle, next);
      place(stops[i] as RAPIER.RigidBody, stopPose(cradle, control.stops[i] as number), next);
    }
    if (gate !== null) {
      place(gate, { position: GATE_POSE.position.clone().addScaledVector(GATE_OPEN_OFFSET, control.gate), rotation: GATE_POSE.rotation }, next);
    }
  };

  return {
    build(world) {
      for (const track of [entryTrack(), exitTrack()]) {
        addRail(rapier, world, track.path);
        const fixed = world.createRigidBody(rapier.RigidBodyDesc.fixed());
        for (const wall of walls(track)) solid(rapier, world, wall, fixed);
      }
      cradles = [];
      stops = [];
      for (let i = 0; i < GONDOLAS; i++) {
        const cradle = cradlePose(control.phi(i), control.tips[i] as number);
        const body = kinematic(world, cradle);
        addRail(rapier, world, CRADLE_PATH, {}, body);
        for (const part of cradleParts()) solid(rapier, world, part, body);
        cradles.push(body);
        stops.push(bar(world, stopPose(cradle, control.stops[i] as number)));
      }
      gate = bar(world, GATE_POSE);
      pose(false);
    },
    reset() {
      control.reset();
    },
    step(dt) {
      control.step(
        dt,
        ctx.marbles().map((m) => ({ position: m.body.translation(), velocity: m.body.linvel() })),
      );
      pose(true);
    },
    sync() {
      view.sync();
    },
    metrics(): Metrics {
      return { turns: control.angle() / PITCH, moving: control.phase === "moving" };
    },
  };
}

export const stage: StageDefinition = {
  id: "M25",
  entry: ENTRY,
  exit: EXIT,
  volumes: VOLUMES,
  plate: PLATE,
  sound: { pass: { preset: "bell", pitch: 1.1, gain: 0.5 } },
  create,
};
