import { Quaternion } from "three";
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

/** A fixed or driven box that a marble can touch, with the surface the standard rail has. */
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

  const place = (body: RAPIER.RigidBody, pose: Pose, dt: number): void => {
    const { position: p, rotation: q } = pose;
    if (dt > 0) {
      if (!body.isDynamic()) body.setBodyType(rapier.RigidBodyType.Dynamic, true);
      const current = body.translation();
      body.setLinvel({ x: (p.x - current.x) / dt, y: (p.y - current.y) / dt, z: (p.z - current.z) / dt }, true);
      const delta = q.clone().multiply(new Quaternion().copy(body.rotation()).invert()).normalize();
      if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w);
      const sine = Math.hypot(delta.x, delta.y, delta.z);
      const scale = sine < 1e-9 ? 2 / dt : 2 * Math.atan2(sine, delta.w) / (sine * dt);
      body.setAngvel({ x: delta.x * scale, y: delta.y * scale, z: delta.z * scale }, true);
    } else {
      body.setTranslation(p, true);
      body.setRotation(q, true);
    }
  };

  // The wheel drive controls only its own parts. Dynamic CCD on both contact partners
  // prevents a fast rising cradle from advancing through a CCD-enabled marble.
  const driven = (world: RAPIER.World, pose: Pose): RAPIER.RigidBody => {
    const body = world.createRigidBody(
      rapier.RigidBodyDesc.dynamic().setGravityScale(0).setCanSleep(false).setAdditionalMass(10).setCcdEnabled(true),
    );
    place(body, pose, 0);
    return body;
  };

  /** A bar across the rail that stops a marble. */
  const bar = (world: RAPIER.World, pose: Pose): RAPIER.RigidBody => {
    const body = driven(world, pose);
    world.createCollider(
      rapier.ColliderDesc.cuboid(PIN.half.x, PIN.half.y, PIN.half.z).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution),
      body,
    );
    return body;
  };

  // This listener is registered before the machine's physics step. Park the drive
  // when registry stepping is suspended, so a paused carrier cannot coast away.
  ctx.rt.sim.afterStep.on(() => {
    if (ctx.rt.registry.isOperating(ctx.id)) return;
    for (const body of [...cradles, ...stops, ...(gate === null ? [] : [gate])]) {
      body.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true);
      body.setNextKinematicTranslation(body.translation());
      body.setNextKinematicRotation(body.rotation());
    }
  });

  /** Drives every moving part to its next wheel pose over the coming step. */
  const pose = (dt: number): void => {
    for (let i = 0; i < GONDOLAS; i++) {
      const cradle = cradlePose(control.phi(i), control.tips[i] as number);
      place(cradles[i] as RAPIER.RigidBody, cradle, dt);
      place(stops[i] as RAPIER.RigidBody, stopPose(cradle, control.stops[i] as number), dt);
    }
    if (gate !== null) {
      place(gate, { position: GATE_POSE.position.clone().addScaledVector(GATE_OPEN_OFFSET, control.gate), rotation: GATE_POSE.rotation }, dt);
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
        const body = driven(world, cradle);
        addRail(rapier, world, CRADLE_PATH, {}, body);
        for (const part of cradleParts()) solid(rapier, world, part, body);
        cradles.push(body);
        stops.push(bar(world, stopPose(cradle, control.stops[i] as number)));
      }
      gate = bar(world, GATE_POSE);
      pose(0);
    },
    reset() {
      control.reset();
    },
    step(dt) {
      control.step(
        dt,
        ctx.marbles().map((m) => ({ position: m.body.translation(), velocity: m.body.linvel() })),
      );
      pose(dt);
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
