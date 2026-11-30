import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, CylinderGeometry, Group, Matrix4, Quaternion, Vector3 } from "three";
import { MARBLE, SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { inBox } from "../../tracker";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition } from "../../types";

/** M22; R01, R07, R10, R14, R16, R17, R28, R30. */
const layout = stageLayout("M22");
const pitches = [1, 9 / 8, 5 / 4, 4 / 3, 3 / 2, 5 / 3];
// Six brass bell lips form a descending staircase. Glass cheeks retain the
// bouncing ball, while the open top keeps the entire cascade visible.
// A driven rake sweeps the lower rail around the quarter turn at port speed.
// All propulsion is through collider contact with its rotating brass paddles.
const lips = pitches.map((_, i) => ({
  a: new Vector3(-1.875, 3.89 - i * 0.125, -1.54 - i * 0.145),
  b: new Vector3(-1.875, 3.87 - i * 0.125, -1.685 - i * 0.145),
}));
const outlet = [
  { x: -1.875, y: 3.18, z: -2.31 },
  { x: -1.875, y: 3.15, z: -2.41 },
  ...Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const angle = t * Math.PI / 2;
    return { x: -1.7 - 0.175 * Math.cos(angle), y: 3.1 + 0.04 * (1 - t) ** 2, z: -2.45 - 0.175 * Math.sin(angle) };
  }),
  layout.exit.position,
];

export const stage: StageDefinition = {
  id: "M22", entry: layout.entry, exit: layout.exit, volumes: layout.volumes,
  plate: { position: { x: -2.45, y: 3.7, z: -2.9 }, yaw: Math.PI },
  sound: { pass: { preset: "chime", pitch: 5 / 3, gain: 0.15 } },
  create(ctx) {
    const sweep = new Group();
    sweep.position.set(-1.7, 3.13, -2.45);
    const paddles = Array.from({ length: 12 }, (_, i) => {
      const angle = i * Math.PI / 6;
      const mesh = ctx.rt.materials.mesh(new BoxGeometry(0.06, 0.08, 0.006), "brass");
      mesh.position.set(-0.175 * Math.cos(angle), 0, -0.175 * Math.sin(angle));
      mesh.rotation.y = -angle;
      mesh.castShadow = true;
      sweep.add(mesh);
      return mesh;
    });
    const hub = ctx.rt.materials.mesh(new CylinderGeometry(0.035, 0.035, 0.04, 16), "steel");
    hub.castShadow = true;
    sweep.add(hub);
    for (const paddle of paddles) {
      const spoke = ctx.rt.materials.mesh(new BoxGeometry(0.175, 0.008, 0.008), "brass");
      spoke.position.copy(paddle.position).multiplyScalar(0.5);
      spoke.rotation.y = paddle.rotation.y;
      spoke.position.y = -0.06;
      spoke.castShadow = true;
      sweep.add(spoke);
    }
    ctx.root.add(sweep);
    let sweepBody: RAPIER.RigidBody;
    let angle = 0;
    const up = new Vector3(0, 1, 0);
    const sweepRotation = new Quaternion();
    const parts: { half: Vector3; at: Vector3; rotation: Quaternion; bell: number }[] = [];
    const bells: { collider: RAPIER.Collider; index: number }[] = [];
    const struck = new Map<number, number>();
    const counts = Array<number>(6).fill(0);
    const box = (a: Vector3, b: Vector3, width: number, thickness: number, material: "brass" | "glass", bell = -1): void => {
      const d = b.clone().sub(a);
      const forward = d.clone().normalize();
      const side = new Vector3().crossVectors(new Vector3(0, 1, 0), forward);
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
      side.normalize();
      const normal = new Vector3().crossVectors(forward, side).normalize();
      const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(side, normal, forward));
      const at = a.clone().add(b).multiplyScalar(0.5);
      const half = new Vector3(width / 2, thickness / 2, d.length() / 2);
      const mesh = ctx.rt.materials.mesh(new BoxGeometry(width, thickness, d.length()), material);
      mesh.position.copy(at);
      mesh.quaternion.copy(rotation);
      mesh.castShadow = true;
      ctx.root.add(mesh);
      parts.push({ half, at, rotation, bell });
    };
    const trunk = ctx.rt.materials.mesh(new CylinderGeometry(0.018, 0.022, 1.35, 12), "wood");
    trunk.position.set(-2.06, 3.6, -2.0);
    trunk.castShadow = true;
    ctx.root.add(trunk);
    lips.forEach(({ a, b }, i) => {
      const branch = ctx.rt.materials.mesh(new CylinderGeometry(0.005, 0.005, Math.hypot(0.185, (a.z + b.z) / 2 + 2), 8), "steel");
      branch.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(0.185, 0, (a.z + b.z) / 2 + 2).normalize());
      branch.position.set(-1.9675, a.y - 0.055, ((a.z + b.z) / 2 - 2) / 2);
      branch.castShadow = true;
      ctx.root.add(branch);
      box(a.clone().add(new Vector3(0, -MARBLE.radius - 0.004, 0)),
        b.clone().add(new Vector3(0, -MARBLE.radius - 0.004, 0.035)), 0.055, 0.008, "brass", i);
      box(new Vector3(-1.875, b.y + 0.06, b.z + 0.02),
        new Vector3(-1.875, b.y - (i === 5 ? 0.025 : 0.055), b.z - 0.03), 0.055, 0.008, "brass", i);
      // A flared, open bell skirt beneath each struck lip, sized by its pitch.
      const skirt = ctx.rt.materials.mesh(new CylinderGeometry(0.035, 0.08 / pitches[i]!, 0.055, 24, 1, true), "brass");
      skirt.position.set(a.x, b.y - 0.055, b.z - 0.005);
      skirt.castShadow = true;
      ctx.root.add(skirt);
    });
    for (const x of [-1.8975, -1.8525]) {
      box(new Vector3(x, 3.95, -1.63), new Vector3(x, 3.21, -2.36), 0.008, 0.18, "glass");
    }
    for (let i = 0; i + 1 < outlet.length; i++) {
      const a = new Vector3().copy(outlet[i]!);
      const b = new Vector3().copy(outlet[i + 1]!);
      box(a.clone().add(new Vector3(0, -0.029, 0)), b.clone().add(new Vector3(0, -0.029, 0)), 0.06, 0.008, "brass");
      if (i >= 2) box(a.clone().add(new Vector3(0, 0.031, 0)), b.clone().add(new Vector3(0, 0.031, 0)), 0.06, 0.008, "glass");
      const side = new Vector3().crossVectors(new Vector3(0, 1, 0), b.clone().sub(a)).normalize();
      for (const sign of [-1, 1]) {
        const offset = side.clone().multiplyScalar(sign * 0.025);
        box(a.clone().add(offset), b.clone().add(offset), 0.008, 0.12, "glass");
      }
    }
    const inlet = [layout.entry.position, { x: -1.875, y: 3.9, z: -1.55 }];
    for (const path of [inlet, outlet]) ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
    return {
      build(world) {
        bells.length = 0;
        sweepBody = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(-1.7, 3.13, -2.45));
        for (const paddle of paddles) {
          world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.03, 0.04, 0.003)
            .setTranslation(paddle.position.x, 0, paddle.position.z).setRotation(paddle.quaternion)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), sweepBody);
        }
        for (const path of [inlet, outlet]) addRail(ctx.rapier, world, path);
        for (const part of parts) {
          const c = world.createCollider(ctx.rapier.ColliderDesc.cuboid(part.half.x, part.half.y, part.half.z)
            .setTranslation(part.at.x, part.at.y, part.at.z).setRotation(part.rotation)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
          if (part.bell >= 0) bells.push({ collider: c, index: part.bell });
        }
      },
      reset() { struck.clear(); counts.fill(0); angle = 0; sweep.rotation.y = 0; },
      sync() { sweep.rotation.y = angle; },
      step(dt) {
        angle = (angle - 0.55 / 0.175 * dt) % (2 * Math.PI);
        sweepBody.setNextKinematicRotation(sweepRotation.setFromAxisAngle(up, angle));
        const active = new Set<number>();
        for (const { id, body } of ctx.marbles()) {
          if (!layout.volumes.some((v) => inBox(body.translation(), v))) continue;
          active.add(id);
          let mask = struck.get(id) ?? 0;
          const marble = body.collider(0);
          bells.forEach(({ collider: bell, index: i }) => {
            if ((mask & (1 << i)) !== 0) return;
            const contact = marble.contactCollider(bell, 0.001);
            if (!contact || contact.distance > 0.001) return;
            mask |= 1 << i;
            counts[i] = counts[i]! + 1;
            ctx.rt.audio.impulse(lips[i]!.a, { preset: "bell", pitch: pitches[i]!, gain: 0.55 });
          });
          struck.set(id, mask);
        }
        for (const id of struck.keys()) if (!active.has(id)) struck.delete(id);
      },
      metrics: () => Object.fromEntries(counts.map((n, i) => [`bell${i + 1}`, n])),
    };
  },
};
