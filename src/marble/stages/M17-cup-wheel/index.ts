import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, CylinderGeometry, Group, Mesh, Quaternion, Vector3 } from "three";
import { GRAVITY, MARBLE, MARBLE_MASS, SURFACE } from "../../constants";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition, Vec3Like } from "../../types";
import { AXLE, TRACKS, QUARTER, RADIUS, cupPosition, layout } from "./geometry";

/** Balanced wheel inertia and viscous axle brake, in kg m² and N m s. */
const INERTIA = 0.006;
const BRAKE = 0.07;
const HALF = 0.037;
const DEPTH = 0.025;
const FLOOR = MARBLE.radius + 0.003;
const PARTS = [
  { size: [HALF, 0.003, DEPTH], p: [0, -FLOOR, 0] },
  { size: [0.003, 0.05, DEPTH], p: [-HALF, 0.03, 0] },
  { size: [HALF, 0.05, 0.003], p: [0, 0.03, DEPTH] },
  { size: [HALF, 0.012, 0.003], p: [0, 0, -DEPTH] },
] as const;

export const stage: StageDefinition = {
  id: "M17",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: -4.35, y: 5.25, z: 0.7 }, yaw: -Math.PI / 2 },
  sound: { pass: { preset: "chime", pitch: 0.73, gain: 0.45 } },
  create(ctx) {
    const { rapier: r, root, rt } = ctx;
    const brass = rt.materials.get("brass");
    const steel = rt.materials.get("steel");
    const shadow = (mesh: Mesh): Mesh => { mesh.castShadow = true; mesh.receiveShadow = true; return mesh; };
    for (const path of TRACKS) root.add(shadow(railMesh(path, steel)));
    const rotor = new Group();
    rotor.position.set(AXLE.x, AXLE.y, AXLE.z);
    root.add(rotor);
    for (let i = 0; i < 2; i++) {
      const spoke = shadow(new Mesh(new BoxGeometry(0.012, 0.012, RADIUS * 2), brass));
      spoke.rotation.x = Math.PI / 4 + i * QUARTER;
      rotor.add(spoke);
    }
    const axle = shadow(new Mesh(new CylinderGeometry(0.025, 0.025, 0.24, 16), steel));
    axle.rotation.z = Math.PI / 2;
    axle.position.copy(AXLE);
    root.add(axle);
    const support = shadow(new Mesh(new BoxGeometry(0.08, 0.42, 0.12), rt.materials.get("wood")));
    support.position.set(AXLE.x - 0.12, 4.54, AXLE.z);
    root.add(support);

    const shield = shadow(new Mesh(new BoxGeometry(0.006, 0.62, 0.62), rt.materials.get("glass")));
    shield.position.set(AXLE.x - 0.1, AXLE.y, AXLE.z);
    root.add(shield);

    const cupMeshes = Array.from({ length: 4 }, () => {
      const group = new Group();
      for (const part of PARTS) {
        const mesh = shadow(new Mesh(new BoxGeometry(part.size[0] * 2, part.size[1] * 2, part.size[2] * 2), brass));
        mesh.position.set(part.p[0], part.p[1], part.p[2]);
        group.add(mesh);
      }
      root.add(group);
      return group;
    });
    const gateMeshes = cupMeshes.map(() => {
      const mesh = shadow(new Mesh(new BoxGeometry(0.006, 0.1, DEPTH * 2), brass));
      root.add(mesh);
      return mesh;
    });
    const cups: RAPIER.RigidBody[] = [];
    const gates: RAPIER.RigidBody[] = [];
    let angle = 0, omega = 0, index = 0, loaded: number | null = null, settled = 0, dumping = 0;
    let deliveries = 0;
    let releasedMarble = -1;
    const tilts = [0, 0, 0, 0];
    const q = new Quaternion();
    const gateOffset = new Vector3();
    const pose = (i: number): { p: Vec3Like; tilt: number; open: boolean } => {
      const p = cupPosition(angle - i * QUARTER);
      const open = index > 0 && i === (index + 3) % 4;
      return { p, tilt: tilts[i]!, open };
    };
    const sync = (): void => {
      rotor.rotation.x = angle;
      cups.forEach((body, i) => {
        const mesh = cupMeshes[i]!;
        mesh.position.copy(body.translation()); mesh.quaternion.copy(body.rotation());
        gateMeshes[i]!.position.copy(gates[i]!.translation());
        gateMeshes[i]!.quaternion.copy(gates[i]!.rotation());
      });
    };
    return {
      build(world) {
        for (const path of TRACKS) addRail(r, world, path);
        cups.length = 0; gates.length = 0;
        for (let i = 0; i < 4; i++) {
          const { p } = pose(i);
          const body = world.createRigidBody(r.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z));
          for (const part of PARTS) world.createCollider(r.ColliderDesc.cuboid(part.size[0], part.size[1], part.size[2]).setTranslation(part.p[0], part.p[1], part.p[2])
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
          cups.push(body);
          const gate = world.createRigidBody(r.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x + HALF, p.y + 0.03, p.z));
          world.createCollider(r.ColliderDesc.cuboid(0.003, 0.05, DEPTH).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), gate);
          gates.push(gate);
        }
        sync();
      },
      reset() { angle = 0; omega = 0; index = 0; loaded = null; settled = 0; dumping = 0; deliveries = 0; releasedMarble = -1; tilts.fill(0); },
      step(dt) {
        const loading = cupPosition(0);
        if (loaded === null && dumping === 0) {
          const marble = ctx.marbles().find(({ body }) => {
            const p = body.translation();
            return Math.abs(p.x - loading.x) < 0.03 && Math.abs(p.z - loading.z) < 0.032 && Math.abs(p.y - loading.y) < 0.025;
          });
          settled = marble ? settled + dt : 0;
          if (marble && settled >= 0.08) loaded = marble.id;
        }
        if (loaded !== null) {
          const marble = ctx.marbles().find((m) => m.id === loaded)!;
          // The load's gravitational moment drives the balanced wheel against its axle brake.
          const torque = MARBLE_MASS * GRAVITY * Math.max(0, marble.body.translation().z - AXLE.z);
          const stop = (index + 1) * QUARTER;
          const brakeLimit = Math.sqrt(2 * 4 * (stop - angle));
          omega = Math.max(0, Math.min(2, brakeLimit, omega + (torque - BRAKE * omega) / INERTIA * dt));
          angle = Math.min(stop, angle + omega * dt);
          if (angle === stop) {
            releasedMarble = loaded; index++; omega = 0; loaded = null; settled = 0; dumping = 0.6; deliveries++;
            rt.audio.impulse(AXLE, { preset: "tick", pitch: 0.61, gain: 0.25 });
          }
        } else dumping = Math.max(0, dumping - dt);
        cups.forEach((body, i) => {
          const target = index > 0 && i === (index + 3) % 4 ? -0.65 : 0;
          tilts[i] = tilts[i]! + Math.max(-3 * dt, Math.min(3 * dt, target - tilts[i]!));
          const { p, tilt, open } = pose(i);
          q.setFromAxisAngle(new Vector3(0, 0, 1), tilt);
          body.setNextKinematicTranslation(p); body.setNextKinematicRotation(q);
          gateOffset.set(HALF, open ? -0.12 : 0.03, 0).applyQuaternion(q);
          gates[i]!.setNextKinematicTranslation({ x: p.x + gateOffset.x, y: p.y + gateOffset.y, z: p.z });
          gates[i]!.setNextKinematicRotation(q);
        });
      },
      sync,
      metrics: () => ({ angle, angularSpeed: omega, deliveries, loadedMarble: loaded ?? -1, releasedMarble }),
    };
  },
};
