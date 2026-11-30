import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, CylinderGeometry, Matrix4, Quaternion, TorusGeometry, Vector3 } from "three";
import { MARBLE, SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import { inBox } from "../../tracker";
import type { StageDefinition, Vec3Like } from "../../types";

/** M12; R01, R07, R10, R14, R16, R17, R28, R30. */
const layout = stageLayout("M12");
const heads = [0, 1, 2].map((i) => ({ x: -0.25 - i * 0.25, y: 5.95 - i * 0.15, z: 2.625 }));
const inlet = [layout.entry.position, { x: -0.1, y: 6.1, z: 2.625 }];
const plan = [
  { x: -0.86, z: 2.625 }, { x: -1.12, z: 2.625 },
  ...Array.from({ length: 9 }, (_, i) => {
    const a = (i + 1) / 9 * Math.PI / 2;
    return { x: -1.12 - 0.18 * Math.sin(a), z: 2.445 + 0.18 * Math.cos(a) };
  }),
  { x: -1.3, z: 2.055 },
  ...Array.from({ length: 9 }, (_, i) => {
    const a = (i + 1) / 9 * Math.PI / 2;
    return { x: -1.48 + 0.18 * Math.cos(a), z: 2.055 - 0.18 * Math.sin(a) };
  }),
  { x: -1.5, z: 1.875 },
];
let length = 0;
const distances = plan.map((p, i) => {
  if (i) length += Math.hypot(p.x - plan[i - 1]!.x, p.z - plan[i - 1]!.z);
  return length;
});
const outlet = plan.map((p, i) => ({ ...p, y: 5.4 + 0.12 * (1 - distances[i]! / length) ** 2 }));

export const stage: StageDefinition = {
  id: "M12", entry: layout.entry, exit: layout.exit, volumes: layout.volumes,
  plate: { position: { x: -0.7, y: 6.3, z: 2.9 }, yaw: 0 },
  sound: { pass: { preset: "chime", pitch: 0.75, gain: 0.2 } },
  create(ctx) {
    const parts: { at: Vector3; half: Vector3; rotation: Quaternion; polished: boolean }[] = [];
    const drums: { collider: RAPIER.Collider; index: number }[] = [];
    const progress = new Map<number, { mask: number; cup: boolean }>();
    let cupPart: typeof parts[number];
    let cupFloor: RAPIER.Collider;
    const counts = [0, 0, 0];
    let caught = 0;
    const box = (a: Vec3Like, b: Vec3Like, width: number, height: number, material: "steel" | "glass") => {
      const forward = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
      const length = forward.length();
      forward.normalize();
      const side = new Vector3().crossVectors(new Vector3(0, 1, 0), forward).normalize();
      const normal = new Vector3().crossVectors(forward, side).normalize();
      const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(side, normal, forward));
      const at = new Vector3(a.x + b.x, a.y + b.y, a.z + b.z).multiplyScalar(0.5);
      const half = new Vector3(width / 2, height / 2, length / 2);
      const mesh = ctx.rt.materials.mesh(new BoxGeometry(width, height, length), material);
      mesh.position.copy(at); mesh.quaternion.copy(rotation); mesh.castShadow = true;
      ctx.root.add(mesh);
      const part = { at, half, rotation, polished: material === "glass" };
      parts.push(part);
      return part;
    };
    heads.forEach((p) => {
      const membrane = ctx.rt.materials.mesh(new CylinderGeometry(0.125, 0.125, 0.006, 32), "steel");
      membrane.position.set(p.x, p.y - MARBLE.radius - 0.003, p.z);
      membrane.rotation.z = Math.atan(0.064); membrane.castShadow = true;
      ctx.root.add(membrane);
      const hoop = ctx.rt.materials.mesh(new TorusGeometry(0.13, 0.008, 8, 32), "brass");
      hoop.rotation.x = Math.PI / 2; hoop.position.set(p.x, p.y - 0.025, p.z); hoop.castShadow = true;
      ctx.root.add(hoop);
      const shell = ctx.rt.materials.mesh(new CylinderGeometry(0.13, 0.13, 0.09, 32, 1, true), "wood");
      shell.position.set(p.x, p.y - 0.07, p.z); shell.castShadow = true; ctx.root.add(shell);
    });
    for (const z of [2.6065, 2.6435]) {
      box({ x: -0.09, y: 5.92, z }, { x: -0.9, y: 5.92, z }, 0.008, 0.7, "glass");
    }
    const cup = ctx.rt.materials.mesh(new CylinderGeometry(0.08, 0.04, 0.08, 24, 1, true), "brass");
    cup.position.set(-0.9, 5.47, 2.625); cup.castShadow = true; ctx.root.add(cup);
    // The open cup drains into a shallow glass-sided gutter. The final flat
    // segment meets the standard two-rod rail at the fixed exit port.
    for (let i = 0; i + 1 < outlet.length; i++) {
      const a = new Vector3().copy(outlet[i]!);
      const b = new Vector3().copy(outlet[i + 1]!);
      const floor = box(a.clone().add(new Vector3(0, -0.0155, 0)), b.clone().add(new Vector3(0, -0.0155, 0)), 0.06, 0.006, "steel");
      if (i === 0) cupPart = floor;
      if (i > 0) box(a.clone().add(new Vector3(0, 0.042, 0)), b.clone().add(new Vector3(0, 0.042, 0)), 0.06, 0.006, "glass");
      const side = new Vector3().crossVectors(new Vector3(0, 1, 0), b.clone().sub(a)).normalize();
      for (const sign of [-1, 1]) {
        const offset = side.clone().multiplyScalar(sign * 0.019).add(new Vector3(0, 0.055, 0));
        box(a.clone().add(offset), b.clone().add(offset), 0.008, 0.16, "glass");
      }
    }
    const exitRail = [outlet[outlet.length - 2]!, layout.exit.position];
    for (const path of [inlet, exitRail]) ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
    return {
      build(world) {
        drums.length = 0;
        for (const path of [inlet, exitRail]) addRail(ctx.rapier, world, path);
        heads.forEach((p, index) => {
          const collider = world.createCollider(ctx.rapier.ColliderDesc.cylinder(0.003, 0.125)
            .setTranslation(p.x, p.y - MARBLE.radius - 0.003, p.z)
            .setRotation(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.atan(0.064)))
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
          drums.push({ collider, index });
        });
        for (const part of parts) {
          const collider = world.createCollider(ctx.rapier.ColliderDesc.cuboid(part.half.x, part.half.y, part.half.z)
            .setTranslation(part.at.x, part.at.y, part.at.z).setRotation(part.rotation)
            .setFriction(part.polished ? 0 : SURFACE.friction).setRestitution(SURFACE.restitution)
            .setFrictionCombineRule(part.polished ? ctx.rapier.CoefficientCombineRule.Min : ctx.rapier.CoefficientCombineRule.Average));
          if (part === cupPart) cupFloor = collider;
        }
      },
      reset() { progress.clear(); counts.fill(0); caught = 0; },
      step() {
        for (const { id, body } of ctx.marbles()) {
          const p = body.translation();
          if (!layout.volumes.some((volume) => inBox(p, volume))) {
            progress.delete(id); continue;
          }
          const state = progress.get(id) ?? { mask: 0, cup: false };
          for (const { collider, index } of drums) {
            if (state.mask & (1 << index)) continue;
            const contact = body.collider(0).contactCollider(collider, 0.001);
            if (!contact || contact.distance > 0.001) continue;
            state.mask |= 1 << index;
            counts[index] = counts[index]! + 1;
            ctx.rt.audio.impulse(heads[index]!, { preset: "clank", pitch: 0.7 + index * 0.2, gain: 0.5 });
          }
          if (!state.cup && state.mask === 7) {
            const contact = body.collider(0).contactCollider(cupFloor, 0.001);
            if (contact && contact.distance <= 0.001) {
              state.cup = true; caught++;
            }
          }
          progress.set(id, state);
        }
      },
      metrics: () => ({ drum1: counts[0]!, drum2: counts[1]!, drum3: counts[2]!, caught }),
    };
  },
};
