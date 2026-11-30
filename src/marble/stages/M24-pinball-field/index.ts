import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, CylinderGeometry, Matrix4, Quaternion, Vector3 } from "three";
import { SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition, Vec3Like } from "../../types";

const layout = stageLayout("M24");
const tilt = Math.atan(0.8);
const rotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -tilt);
const normal = new Vector3(0, Math.cos(tilt), -Math.sin(tilt));
const height = (z: number): number => 4.6 + 0.8 * (z + 3);
const point = (x: number, z: number, lift = 0): Vector3 =>
  new Vector3(x, height(z), z).addScaledVector(normal, lift);
const bumpers = [[-0.33, -3.35], [-0.8, -3.48], [-0.5, -3.68], [-1.02, -3.7]] as const;
// The parabolic lead-in removes a sharp rail joint at the horizontal entry.
const feed = Array.from({ length: 11 }, (_, i) => {
  const d = i * 0.02;
  return { x: -0.375, y: 4.6 - 2 * d * d, z: -3 - d };
});
const drainFloor = (x: number, z: number): number => 3.6835 - 0.08 * x + 0.25 * (z + 4.125);
const drain = [{ x: -0.26, y: 3.7, z: -4.125 }, layout.exit.position];

/** M24; section 5, R01, R07, R10, R14, R16, R17, R28, R30. */
export const stage: StageDefinition = {
  id: "M24",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: -1.25, y: 4.7, z: -4.3 }, yaw: Math.PI },
  sound: { pass: { preset: "chime", pitch: 1.6, gain: 0.45 } },
  create(ctx) {
    const { rapier, rt, root } = ctx;
    const fixed: { position: Vec3Like; half: Vector3; rotation: Quaternion }[] = [];
    const box = (name: string, position: Vector3, half: Vector3, q: Quaternion, material: "wood" | "steel" | "glass") => {
      const mesh = rt.materials.mesh(new BoxGeometry(half.x * 2, half.y * 2, half.z * 2), material);
      mesh.name = name;
      mesh.position.copy(position);
      mesh.quaternion.copy(q);
      mesh.castShadow = mesh.receiveShadow = true;
      root.add(mesh);
      fixed.push({ position, half, rotation: q });
      return mesh;
    };
    box("inclined playfield", point(-0.73, -3.48, -0.0275), new Vector3(0.64, 0.015, 0.59), rotation, "wood");
    box("glass playfield cover", point(-0.73, -3.72, 0.028), new Vector3(0.64, 0.004, 0.32), rotation, "glass");
    const wall = (a: Vector3, b: Vector3) => {
      const d = b.clone().sub(a);
      const along = d.clone().normalize();
      const across = along.clone().cross(new Vector3(0, 1, 0)).normalize();
      const up = across.clone().cross(along);
      const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(along, up, across));
      box("glass guide", a.clone().add(b).multiplyScalar(0.5), new Vector3(d.length() / 2, 0.07, 0.012), q, "glass");
    };
    wall(point(-1.35, -3.1, 0.05), point(-1.35, -3.92, 0.05));
    wall(point(-1.35, -3.11, 0.04), point(-0.45, -3.11, 0.04));
    wall(point(-0.30, -3.11, 0.04), point(-0.13, -3.11, 0.04));
    wall(point(-0.13, -3.1, 0.05), point(-0.13, -4.02, 0.05));
    // A continuous floor slopes both toward the drain and toward its exit.
    // Keeping the guides upright avoids a twisted end cap across the rail.
    const troughNormal = new Vector3(0.08, 1, -0.25).normalize();
    box("sloping drain trough", new Vector3(-0.7, drainFloor(-0.7, -4.06), -4.06).addScaledVector(troughNormal, -0.012),
      new Vector3(0.65, 0.012, 0.23), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), troughNormal), "wood");
    wall(new Vector3(-1.35, 3.84, -4.155), new Vector3(-0.015, 3.74, -4.155));
    // Close the trough's left edge below the playfield guide, including flipper rebounds.
    wall(new Vector3(-1.35, drainFloor(-1.35, -3.9) + 0.05, -3.9),
      new Vector3(-1.35, drainFloor(-1.35, -4.17) + 0.05, -4.17));
    wall(new Vector3(-0.10, 3.85, -3.86), new Vector3(-0.10, 3.74, -4.095));
    wall(new Vector3(-0.10, 3.74, -4.095), new Vector3(-0.015, 3.74, -4.095));
    root.add(railMesh(feed, rt.materials.get("steel")), railMesh(drain, rt.materials.get("steel")));
    const bumperMeshes = bumpers.map(([x, z], i) => {
      const mesh = rt.materials.mesh(new CylinderGeometry(0.065, 0.065, 0.08, 24), "brass");
      mesh.name = `bumper ${i + 1}`;
      mesh.position.copy(point(x, z, 0.0275));
      mesh.quaternion.copy(rotation);
      mesh.castShadow = true;
      root.add(mesh);
      return mesh;
    });
    const flippers = [-1, 1].map((side) => {
      // Sweep through the marble's centre: a raised underside pinches it against the board.
      const pivot = point(side < 0 ? -0.92 : -0.32, -3.91);
      const mesh = rt.materials.mesh(new BoxGeometry(0.24, 0.028, 0.035), "steel");
      mesh.name = side < 0 ? "left automatic flipper" : "right automatic flipper";
      mesh.position.copy(pivot);
      mesh.quaternion.copy(rotation);
      mesh.castShadow = true;
      root.add(mesh);
      return { pivot, mesh, side, body: null as RAPIER.RigidBody | null };
    });
    // Friction against these driven rollers governs the drain speed; no forces are applied to marbles.
    const rollers = [-0.18, -0.075].map((x) => {
      const mesh = rt.materials.mesh(new CylinderGeometry(0.045, 0.045, 0.06, 24), "brass");
      mesh.name = "drain governor roller";
      mesh.position.set(x, drainFloor(x, -4.125) + 0.0125 + 0.0565, -4.125);
      mesh.rotation.x = Math.PI / 2;
      mesh.castShadow = true;
      root.add(mesh);
      return { mesh, body: null as RAPIER.RigidBody | null };
    });
    let time = 0;
    let contacts = 0;
    const touching = new Set<string>();
    return {
      build(world) {
        const body = world.createRigidBody(rapier.RigidBodyDesc.fixed());
        for (const b of fixed) world.createCollider(rapier.ColliderDesc.cuboid(b.half.x, b.half.y, b.half.z)
          .setTranslation(b.position.x, b.position.y, b.position.z).setRotation(b.rotation)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
        addRail(rapier, world, feed);
        addRail(rapier, world, drain);
        for (const mesh of bumperMeshes) world.createCollider(rapier.ColliderDesc.cylinder(0.04, 0.065)
          .setTranslation(mesh.position.x, mesh.position.y, mesh.position.z).setRotation(rotation)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
        for (const f of flippers) {
          f.body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(f.pivot.x, f.pivot.y, f.pivot.z).setRotation(rotation));
          world.createCollider(rapier.ColliderDesc.cuboid(0.12, 0.014, 0.0175)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), f.body);
        }
        for (const r of rollers) {
          r.body = world.createRigidBody(rapier.RigidBodyDesc.kinematicVelocityBased()
            .setTranslation(r.mesh.position.x, r.mesh.position.y, r.mesh.position.z)
            .setRotation(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2))
            .setAngvel({ x: 0, y: 0, z: 36 }));
          world.createCollider(rapier.ColliderDesc.cylinder(0.03, 0.045)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), r.body);
        }
      },
      reset() { time = 0; contacts = 0; touching.clear(); },
      step(dt) {
        time += dt;
        for (const f of flippers) {
          const angle = f.side * (0.25 + 0.35 * Math.sin(time * Math.PI * 3));
          const q = rotation.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle));
          f.body?.setNextKinematicRotation(q);
        }
        for (const { id, body } of ctx.marbles()) {
          const p = body.translation();
          bumperMeshes.forEach((m, i) => {
            const key = `${id}:${i}`;
            const close = m.position.distanceTo(new Vector3(p.x, p.y, p.z)) < 0.095;
            if (close && !touching.has(key)) {
              contacts++;
              rt.audio.impulse(m.position, { preset: "bell", pitch: 1.1 + i * 0.17, gain: 0.3 });
              touching.add(key);
            } else if (!close) touching.delete(key);
          });
        }
      },
      sync() {
        for (const f of flippers) if (f.body) { f.mesh.position.copy(f.body.translation()); f.mesh.quaternion.copy(f.body.rotation()); }
        for (const r of rollers) if (r.body) r.mesh.quaternion.copy(r.body.rotation());
      },
      metrics: () => ({ bumpers: 4, flippers: 2, bumperContacts: contacts, drained: ctx.passCount("M24") }),
    };
  },
};
