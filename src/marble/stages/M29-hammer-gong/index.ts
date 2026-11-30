import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, SphereGeometry, Vector3 } from "three";
import { GRAVITY, SURFACE } from "../../constants";
import { STAGE_LAYOUT } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageContext, StageDefinition, StageInstance } from "../../types";
import type { GuardRod } from "./geometry";
import { ENTRY, EXIT, FLOOR_Y, GUARD, PIVOT_Y, RUN_Z, TREADLE, TREADLE_GUARD_LOCAL, TREADLE_LOCAL, approachTrack, exitTrack, guardRods, treadleLine } from "./geometry";
import { GOVERNOR, Governor } from "./governor";

/**
 * M29 Hammer and gong (spec section 5; R01, R07, R14, R16, R17). A marble runs down a banked curve and a straight, under a
 * speed governor, onto a treadle: a short length of rail that pivots across the track just beyond a fixed rail. The marble's
 * weight past the pivot tips the treadle; the counterweighted hammer arm behind the pivot rises beside the track and its
 * brass head strikes a hung gong. The marble rolls on off the level treadle, and the counterweight lowers the hammer to rest.
 */

const plan = STAGE_LAYOUT.find((s) => s.id === "M29");
if (plan === undefined) throw new Error("M29 is missing from the machine plan");

/** Masses (kg) of the treadle's parts, and the torque (N m) by which the hammer side outweighs the track side at rest. */
const BED_MASS = 0.04;
const ARM_MASS = 0.01;
const HAMMER_BIAS = 0.008;
const HEAD_RADIUS = 0.014;
const ANGULAR_DAMPING = 2;
/** The flyballs turn this many radians per metre of the marble's travel, and follow its speed at this rate (1/s). */
const GOVERNOR_GEAR = 8;
const GOVERNOR_RESPONSE = 3;
/** The hammer has struck when the treadle is within this angle of level (radians); it is ready again past this fraction of its rest tilt. */
const STRIKE_MARGIN = 0.004;
const REARM_FRACTION = 0.6;

/** The hammer head's mass such that the hammer side outweighs the track side by `HAMMER_BIAS`. */
const HEAD_MASS = (BED_MASS * (TREADLE.length / 2) + HAMMER_BIAS / GRAVITY - (ARM_MASS * TREADLE.arm) / 2) / TREADLE.arm;

/** The gong: a brass disc hung above the hammer head when the treadle is level, on cords from a bracket on a wooden post. */
const GONG_RADIUS = 0.075;
/** How far to the side of the hammer head the disc's centre is, so that the head strikes the disc's lower rim and clears the track. */
const GONG_OFFSET = 0.025;
const GONG = {
  x: TREADLE.pivotX - TREADLE.arm,
  radius: GONG_RADIUS,
  thickness: 0.008,
  z: RUN_Z + TREADLE.side + GONG_OFFSET,
  /** The disc's centre: its rim at the hammer head sits on the head's top when the treadle is tipped. */
  y: PIVOT_Y - TREADLE.arm * Math.sin(TREADLE.level) + HEAD_RADIUS + Math.sqrt(GONG_RADIUS ** 2 - GONG_OFFSET ** 2) + 0.0005,
} as const;
/** The two cords hang the disc from the bracket this far either side of its centre. */
const CORD_SPREAD = 0.03;

/** Collision groups: the fixed rails and the treadle's parts each touch the marbles (group 1, the default for all) and nothing else. */
const MARBLES = 0x0001;
const FIXED_RAILS = 0x0002;
const TREADLE_PARTS = 0x0004;

/** The treadle's pose in the world: rotation about the z axis by `angle`. */
const zRotation = (angle: number): { x: number; y: number; z: number; w: number } => ({
  x: 0,
  y: 0,
  z: Math.sin(angle / 2),
  w: Math.cos(angle / 2),
});

export const stage: StageDefinition = {
  id: "M29",
  entry: ENTRY,
  exit: EXIT,
  volumes: plan.volumes,
  plate: {
    position: { x: 4.5 * Math.cos(plan.view.yaw), y: plan.view.height, z: 4.5 * Math.sin(plan.view.yaw) },
    yaw: Math.PI / 2 - plan.view.yaw,
  },
  sound: { pass: { preset: "chime", pitch: 1.2, gain: 0.5 } },
  create(ctx: StageContext): StageInstance {
    const { rapier, rt } = ctx;
    const approach = approachTrack();
    const leave = exitTrack();
    // Allow the marble to rise over the receiving rail's rounded inlet nose.
    // Side guards retain it on the level discharge without pinching it from above.
    const guards = guardRods(approach.path, approach.bank).concat(guardRods(leave, [], false));
    const treadleGuards = guardRods(TREADLE_GUARD_LOCAL);
    const governor = new Governor([approach.path, treadleLine(), leave]);

    let treadle: RAPIER.RigidBody | null = null;
    let strikes = 0;
    let lastStrikeSpeed = 0;
    let armed = true;
    let peakSpeed = 0;
    let gongSwing = 0;
    let gongAmplitude = 0;
    let gongTime = 0;
    let governorAngle = 0;
    let governorSpin = 0;

    // Meshes: built once.
    const steel = rt.materials.get("steel");
    const brass = rt.materials.get("brass");
    const wood = rt.materials.get("wood");
    const shadowed = <T extends Mesh>(mesh: T): T => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };
    const put = (mesh: Mesh, x: number, y: number, z: number, parent: Group = ctx.root): Mesh => {
      mesh.position.set(x, y, z);
      parent.add(shadowed(mesh));
      return mesh;
    };

    ctx.root.add(railMesh(approach.path, steel, { bank: approach.bank }));
    ctx.root.add(railMesh(leave, steel));
    const guardRodsMesh = (rods: readonly GuardRod[]): InstancedMesh => {
      const mesh = new InstancedMesh(new CylinderGeometry(GUARD.radius, GUARD.radius, 1, 6), steel, rods.length);
      rods.forEach((g, i) => {
        mesh.setMatrixAt(i, new Matrix4().compose(g.centre, g.quaternion, new Vector3(1, g.length, 1)));
      });
      mesh.castShadow = true;
      return mesh;
    };
    ctx.root.add(guardRodsMesh(guards));

    // Wooden supports from the floor of the stage up to the underside of the track.
    const underside = (y: number): number => y - 0.03;
    let lastSupport = -Infinity;
    for (const p of approach.path) {
      if (Math.hypot(p.x - ENTRY.position.x, p.z - ENTRY.position.z) - lastSupport < 0.45) continue;
      lastSupport = Math.hypot(p.x - ENTRY.position.x, p.z - ENTRY.position.z);
      const height = underside(p.y) - FLOOR_Y;
      if (height < 0.05) continue;
      put(new Mesh(new CylinderGeometry(0.007, 0.007, height, 8), wood), p.x, FLOOR_Y + height / 2, p.z);
    }

    // The treadle group follows the treadle body.
    const treadleGroup = new Group();
    treadleGroup.position.set(TREADLE.pivotX, PIVOT_Y, RUN_Z);
    ctx.root.add(treadleGroup);
    treadleGroup.add(railMesh(TREADLE_LOCAL, steel), guardRodsMesh(treadleGuards));
    put(new Mesh(new BoxGeometry(TREADLE.length, 0.006, 0.04), wood), TREADLE.length / 2, -0.012, 0, treadleGroup);
    put(new Mesh(new BoxGeometry(0.02, 0.008, TREADLE.side - 0.025), brass), 0, -0.01, (TREADLE.side + 0.025) / 2, treadleGroup);
    put(new Mesh(new BoxGeometry(TREADLE.arm, 0.008, 0.012), brass), -TREADLE.arm / 2, 0, TREADLE.side, treadleGroup);
    put(new Mesh(new SphereGeometry(HEAD_RADIUS, 16, 12), brass), -TREADLE.arm, 0, TREADLE.side, treadleGroup);
    const pivotPin = put(new Mesh(new CylinderGeometry(0.006, 0.006, TREADLE.side + 0.06, 10), steel), 0, -0.012, TREADLE.side / 2, treadleGroup);
    pivotPin.rotation.x = Math.PI / 2;
    // The post that carries the pivot pin, beside the track.
    put(new Mesh(new BoxGeometry(0.03, 0.04, 0.012), wood), 0, -0.035, -0.03, treadleGroup);

    // The gong, hung by two cords from a bracket on a post.
    const gongPost = GONG.z + GONG.radius + 0.04;
    const bracketY = GONG.y + GONG.radius + 0.08;
    put(new Mesh(new BoxGeometry(0.03, bracketY - FLOOR_Y, 0.03), wood), GONG.x, FLOOR_Y + (bracketY - FLOOR_Y) / 2, gongPost);
    put(new Mesh(new BoxGeometry(0.02, 0.02, gongPost - (GONG.z - 0.02)), wood), GONG.x, bracketY, (gongPost + GONG.z - 0.02) / 2);
    const swing = new Group();
    swing.position.set(GONG.x, bracketY, GONG.z);
    ctx.root.add(swing);
    const hang = GONG.y + Math.sqrt(GONG.radius ** 2 - CORD_SPREAD ** 2) - bracketY;
    for (const dz of [-CORD_SPREAD, CORD_SPREAD]) {
      put(new Mesh(new CylinderGeometry(0.0015, 0.0015, -hang, 4), steel), 0, hang / 2, dz, swing);
    }
    const disc = put(new Mesh(new CylinderGeometry(GONG.radius, GONG.radius, GONG.thickness, 40), brass), 0, GONG.y - bracketY, 0, swing);
    disc.rotation.z = Math.PI / 2;

    // A speed governor beside the straight: flyballs spin with the marbles' speed.
    const governorGroup = new Group();
    governorGroup.position.set(2.45, FLOOR_Y, RUN_Z + 0.22);
    ctx.root.add(governorGroup);
    put(new Mesh(new BoxGeometry(0.05, 0.02, 0.05), wood), 0, 0.01, 0, governorGroup);
    put(new Mesh(new CylinderGeometry(0.004, 0.004, 0.2, 8), steel), 0, 0.12, 0, governorGroup);
    const flyballs = new Group();
    flyballs.position.y = 0.2;
    governorGroup.add(flyballs);
    for (const sign of [-1, 1]) {
      put(new Mesh(new CylinderGeometry(0.0025, 0.0025, 0.07, 6), steel), sign * 0.035, 0, 0, flyballs).rotation.z = Math.PI / 2;
      put(new Mesh(new SphereGeometry(0.012, 12, 8), brass), sign * 0.07, 0, 0, flyballs);
    }

    const strike = (speed: number): void => {
      strikes += 1;
      lastStrikeSpeed = speed;
      gongAmplitude = Math.min(0.2, 0.05 + speed * 0.3);
      gongTime = 0;
      rt.audio.impulse({ x: GONG.x, y: GONG.y, z: GONG.z }, { preset: "bell", pitch: 0.55, gain: Math.min(1, 0.35 + speed) });
    };

    return {
      build(world) {
        const fixed = world.createRigidBody(rapier.RigidBodyDesc.fixed());
        addRail(rapier, world, approach.path, { bank: approach.bank }, fixed);
        addRail(rapier, world, leave, {}, fixed);
        const addGuards = (rods: readonly GuardRod[], body: RAPIER.RigidBody): void => {
          for (const g of rods) {
            world.createCollider(
              rapier.ColliderDesc.capsule(g.length / 2, GUARD.radius)
                .setTranslation(g.centre.x, g.centre.y, g.centre.z)
                .setRotation({ x: g.quaternion.x, y: g.quaternion.y, z: g.quaternion.z, w: g.quaternion.w })
                .setFriction(SURFACE.friction)
                .setRestitution(SURFACE.restitution),
              body,
            );
          }
        };
        addGuards(guards, fixed);

        const pivot = { x: TREADLE.pivotX, y: PIVOT_Y, z: RUN_Z };
        const body = world.createRigidBody(
          rapier.RigidBodyDesc.dynamic()
            .setTranslation(pivot.x, pivot.y, pivot.z)
            .setRotation(zRotation(TREADLE.rest))
            .setAngularDamping(ANGULAR_DAMPING)
            .setCanSleep(false),
        );
        addRail(rapier, world, TREADLE_LOCAL, {}, body);
        addGuards(treadleGuards, body);
        const solid = (desc: RAPIER.ColliderDesc, mass: number): void => {
          world.createCollider(desc.setMass(mass).setFriction(0.4).setRestitution(0.35), body);
        };
        // The bed under the rails carries the track side's weight; it stays clear of the marble.
        solid(rapier.ColliderDesc.cuboid(TREADLE.length / 2, 0.003, 0.02).setTranslation(TREADLE.length / 2, -0.012, 0), BED_MASS);
        solid(rapier.ColliderDesc.cuboid(TREADLE.arm / 2, 0.004, 0.006).setTranslation(-TREADLE.arm / 2, 0, TREADLE.side), ARM_MASS);
        solid(rapier.ColliderDesc.ball(HEAD_RADIUS).setTranslation(-TREADLE.arm, 0, TREADLE.side), HEAD_MASS);
        world.createCollider(
          rapier.ColliderDesc.cuboid(0.01, 0.004, (TREADLE.side - 0.025) / 2)
            .setTranslation(0, -0.01, (TREADLE.side + 0.025) / 2)
            .setDensity(1),
          body,
        );
        const joint = world.createImpulseJoint(
          rapier.JointData.revolute(pivot, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }),
          fixed,
          body,
          true,
        ) as RAPIER.RevoluteImpulseJoint;
        joint.setLimits(TREADLE.level, TREADLE.rest);
        // The fixed rails and the treadle's overlap at their joints so that a marble crosses them without a bump: they must not push each other.
        for (const [part, membership] of [
          [fixed, FIXED_RAILS],
          [body, TREADLE_PARTS],
        ] as const) {
          for (let i = 0; i < part.numColliders(); i++) part.collider(i).setCollisionGroups(((membership << 16) | MARBLES) >>> 0);
        }
        treadle = body;
      },
      reset() {
        strikes = 0;
        lastStrikeSpeed = 0;
        armed = true;
        peakSpeed = 0;
        gongSwing = 0;
        gongAmplitude = 0;
        gongTime = 0;
        governorAngle = 0;
        governorSpin = 0;
      },
      step(dt) {
        // The flyballs follow the fastest marble on the track through a gear, and run down when there is none.
        governorSpin += (governor.apply(ctx.marbles(), dt) * GOVERNOR_GEAR - governorSpin) * Math.min(1, GOVERNOR_RESPONSE * dt);
        governorAngle += governorSpin * dt;
        if (treadle === null) return;
        const q = treadle.rotation();
        const angle = 2 * Math.atan2(q.z, q.w);
        // The hammer head's speed as the treadle falls toward level; a strike when it arrives.
        const falling = Math.max(0, -treadle.angvel().z) * TREADLE.arm;
        if (angle > TREADLE.level + STRIKE_MARGIN) peakSpeed = Math.max(peakSpeed, falling);
        if (armed && angle <= TREADLE.level + STRIKE_MARGIN && peakSpeed > 0) {
          armed = false;
          strike(peakSpeed);
          peakSpeed = 0;
        } else if (!armed && angle >= TREADLE.rest * REARM_FRACTION) {
          armed = true;
          peakSpeed = 0;
        }
        gongTime += dt;
        gongSwing = gongAmplitude * Math.exp(-1.2 * gongTime) * Math.sin(2 * Math.PI * 2.2 * gongTime);
      },
      sync() {
        if (treadle !== null) {
          const q = treadle.rotation();
          treadleGroup.rotation.set(0, 0, 2 * Math.atan2(q.z, q.w));
        }
        swing.rotation.z = gongSwing;
        flyballs.rotation.y = governorAngle;
      },
      metrics() {
        const q = treadle?.rotation();
        return {
          strikes,
          lastStrikeSpeed,
          treadleAngle: q === undefined ? TREADLE.rest : 2 * Math.atan2(q.z, q.w),
          governorLimit: GOVERNOR.limit,
        };
      },
    };
  },
};
