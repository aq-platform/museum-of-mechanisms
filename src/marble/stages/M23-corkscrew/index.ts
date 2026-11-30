import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Matrix4, Quaternion, Vector3 } from "three";
import { SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition } from "../../types";

/** M23; R01, R07, R10, R14, R16, R17, R28, R30. */
const layout = stageLayout("M23");
const bottom = new Vector3(-1.4, 3.08, -2.625);
const top = new Vector3(-0.375, 4.75, -2.625);
const axis = top.clone().sub(bottom).normalize();
const normal = new Vector3(-axis.y, axis.x, 0);
const orientation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(normal, axis, new Vector3(0, 0, -1)));
const origin = bottom.clone().addScaledVector(normal, -0.10);
const length = bottom.distanceTo(top);
const pitch = 0.30;
const angularSpeed = -2 * Math.PI * 2;
const inlet = [layout.entry.position, { x: -1.475, y: 3.1, z: -2.625 }, bottom];
const outlet = Array.from({ length: 5 }, (_, i) => {
  const t = i / 4;
  return { x: -0.375, y: i >= 3 ? 4.6 : 4.6 + 0.03 * (1 - t) ** 2, z: -2.625 - 0.375 * t };
});

// Shared vertices keep the flight's contact surface continuous at every seam.
const sections = Math.floor((length + 0.24) / pitch * 16);
const vertices = new Float32Array(Array.from({ length: sections + 1 }, (_, i) => {
  const a = i * Math.PI / 8;
  return [0.012, 0.13].flatMap((r) => [-0.004, 0.004].flatMap((dy) =>
    [r * Math.cos(a), pitch * a / (2 * Math.PI) - 0.15 + dy, -r * Math.sin(a)]));
}).flat());
const sides = [0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5];
const faceIndices = [0, 2, 3, 0, 3, 1,
  ...Array.from({ length: sections }, (_, i) => sides.map((v) => i * 4 + v)).flat(),
  ...[0, 1, 3, 0, 3, 2].map((v) => sections * 4 + v)];
const indices = new Uint32Array(faceIndices);

export const stage: StageDefinition = {
  id: "M23", entry: layout.entry, exit: layout.exit, volumes: layout.volumes,
  plate: { position: { x: -0.8, y: 3.8, z: -2.95 }, yaw: Math.PI },
  sound: { pass: { preset: "clank", pitch: 1.35, gain: 0.22 } },
  create(ctx) {
    const screw = new Group();
    const mount = new Group();
    mount.position.copy(origin);
    mount.quaternion.copy(orientation);
    mount.add(screw);
    ctx.root.add(mount);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    geometry.setIndex(Array.from(indices));
    geometry.computeVertexNormals();
    const flight = ctx.rt.materials.mesh(geometry, "brass");
    flight.castShadow = true;
    screw.add(flight);
    const shaft = ctx.rt.materials.mesh(new CylinderGeometry(0.012, 0.012, length + 0.18, 12), "steel");
    shaft.position.y = length / 2;
    shaft.castShadow = true;
    screw.add(shaft);
    const paths = [inlet, [bottom, outlet[0]!], outlet];
    for (const path of paths) ctx.root.add(railMesh(path === outlet ? path.slice(2) : path, ctx.rt.materials.get("steel")));

    const boxes: { at: Vector3; half: Vector3; rotation: Quaternion }[] = [];
    const box = (a: Vector3, b: Vector3, width: number, height: number, material: "glass" | "wood" | "steel"): void => {
      const d = b.clone().sub(a);
      const side = new Vector3().crossVectors(new Vector3(0, 1, 0), d);
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
      side.normalize();
      const up = new Vector3().crossVectors(d, side).normalize();
      const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(side, up, d.clone().normalize()));
      const at = a.clone().add(b).multiplyScalar(0.5);
      const half = new Vector3(width / 2, height / 2, d.length() / 2);
      const mesh = ctx.rt.materials.mesh(new BoxGeometry(width, height, d.length()), material);
      mesh.position.copy(at); mesh.quaternion.copy(rotation); mesh.castShadow = true;
      ctx.root.add(mesh);
      boxes.push({ at, half, rotation });
    };
    // The inlet cheeks keep M22's spacing (25 mm either side), so a marble that reaches the port off-centre is not caught on their ends.
    // Transparent cheeks prevent co-rotation; the marble slides up the fixed
    // two-rod rail as successive turns of the screw press against its underside.
    for (const path of paths) {
      for (let i = 0; i + 1 < path.length; i++) {
        const a = new Vector3().copy(path[i]!);
        const b = new Vector3().copy(path[i + 1]!);
        const d = b.clone().sub(a).normalize();
        const side = new Vector3().crossVectors(new Vector3(0, 1, 0), d);
        if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
        side.normalize();
        const up = new Vector3().crossVectors(d, side).normalize();
        for (const sign of [-1, 1]) {
          if (path === outlet && i < 2 && sign === 1) continue;
          const offset = side.clone().multiplyScalar(sign * (path === inlet ? 0.025 : 0.020));
          box(a.clone().add(offset), b.clone().add(offset).addScaledVector(d, path === paths[1] && sign === 1 ? -0.025 : 0), 0.008, path === outlet ? 0.30 : 0.16, "glass");
        }
        const roof = up.multiplyScalar(0.055);
        if (path === outlet && i >= 2) box(a.clone().add(roof), b.clone().add(roof), 0.05, 0.008, "glass");
      }
    }
    box(new Vector3(-0.405, 4.615, -2.64), new Vector3(-0.375, 4.590, -2.85), 0.45, 0.008, "steel");
    box(new Vector3(-0.43, 4.82, -2.60), new Vector3(-0.43, 4.82, -2.82), 0.20, 0.008, "glass");
    box(new Vector3(-0.70, 4.69, -2.625), new Vector3(-0.395, 4.69, -2.81), 0.008, 0.30, "glass");
    box(bottom.clone().addScaledVector(normal, -0.020), top.clone().addScaledVector(normal, -0.020), 0.08, 0.008, "steel");
    box(bottom.clone().addScaledVector(normal, 0.08), bottom.clone().addScaledVector(axis, 0.20).addScaledVector(normal, 0.045), 0.06, 0.008, "glass");
    box(bottom.clone().addScaledVector(axis, 0.20).addScaledVector(normal, 0.045), top.clone().addScaledVector(normal, 0.055), 0.06, 0.008, "glass");
    box(new Vector3(-1.2, 2.98, -2.53), new Vector3(-0.5, 4.45, -2.53), 0.035, 0.035, "wood");
    // The fixed guide exposes only a narrow strip of the screw to a marble.
    // At this azimuth a helicoid is y = phase - pitch*z/(2πr). Model that
    // strip with tangent plates: their normal velocity is the rotating
    // helicoid's normal velocity, without internal edges between wedges.
    const contacts: { body: RAPIER.RigidBody; collider: RAPIER.Collider; enabled: boolean }[] = [];
    const count = Math.ceil((length + 0.30) / pitch);
    const contactRotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.atan(pitch / (2 * Math.PI * 0.10))).premultiply(orientation);

    // Start with a flight at the loading seat.
    let advance = pitch / 2;
    const contactPoint = new Vector3();
    const contactAt = (i: number): Vector3 => contactPoint.copy(bottom).addScaledVector(axis, -0.15 + i * pitch + advance);
    let angle = -Math.PI;
    screw.rotation.y = angle;
    let turns = 0;
    return {
      build(world) {
        contacts.length = 0;
        for (const path of paths) addRail(ctx.rapier, world, path === outlet ? path.slice(2) : path);
        for (const part of boxes) world.createCollider(ctx.rapier.ColliderDesc.cuboid(part.half.x, part.half.y, part.half.z)
          .setTranslation(part.at.x, part.at.y, part.at.z).setRotation(part.rotation)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
        for (let i = 0; i < count; i++) {
          const p = contactAt(i);
          const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased()
            .setTranslation(p.x, p.y, p.z).setRotation(contactRotation).setAdditionalSolverIterations(8));
          const collider = world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.030, 0.004, 0.025)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
          contacts.push({ body, collider, enabled: true });
        }
      },
      step(dt) {
        angle = (angle + angularSpeed * dt) % (2 * Math.PI);
        turns += -angularSpeed * dt / (2 * Math.PI);
        advance += -angularSpeed * pitch / (2 * Math.PI) * dt;
        if (advance >= pitch) {
          advance -= pitch;
          // Relabel the identical successive flight sections at the branch
          // boundary. No marble changes pose, velocity or forces here.
          const departed = contacts.pop()!;
          contacts.unshift(departed);
          departed.body.setTranslation(contactAt(0), true);
        }
        contacts.forEach((contact, i) => {
          const enabled = -0.15 + i * pitch + advance <= length + 0.07;
          if (contact.enabled !== enabled) {
            contact.collider.setEnabled(enabled);
            contact.enabled = enabled;
          }
          contact.body.setNextKinematicTranslation(contactAt(i));
        });
      },
      sync() { screw.rotation.y = angle; },
      reset() { advance = pitch / 2; angle = -Math.PI; turns = 0; screw.rotation.y = angle; },
      metrics: () => ({ turns, rise: layout.exit.position.y - layout.entry.position.y, axialSpeed: -angularSpeed * pitch / (2 * Math.PI) }),
    };
  },
};
