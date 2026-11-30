import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Mesh, Quaternion, Vector3, Matrix4 } from "three";
import { SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition, Vec3Like } from "../../types";

const layout = stageLayout("M10");
const START = new Vector3(2.65, 5.03, 1.875);
const END = new Vector3(2.65, 6.68, 1.875);
const DIRECTION = END.clone().sub(START).normalize();
const AXIS = START.clone().add(new Vector3(0, 0, 0.052));
const ORIENTATION = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.atan2(-DIRECTION.x, DIRECTION.y));
const PITCH = 0.12;
const OMEGA = 2 * Math.PI / 0.22;
const HEIGHT = START.distanceTo(END);

/** A continuous annular flight, with the same triangles used for rendering and contact. */
function flight(): { vertices: Float32Array; indices: Uint32Array } {
  const vertices: number[] = [];
  const indices: number[] = [];
  const count = Math.ceil((HEIGHT + 0.10) / PITCH * 24);
  for (let i = 0; i <= count; i++) {
    const y = (HEIGHT + 0.10) * i / count - 0.10;
    const theta = y / PITCH * 2 * Math.PI;
    for (const offset of [-0.01, 0.01]) {
      for (const r of [0.012, 0.09]) vertices.push(r * Math.cos(theta), y + offset, r * Math.sin(theta));
    }
    if (i < count) {
      const j = 4 * i;
      for (const [a, b, c, d] of [[0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) {
        indices.push(j + a, j + b, j + c, j + a, j + c, j + d);
      }
    }
  }
  indices.push(0, 2, 3, 0, 3, 1);
  const last = 4 * count;
  indices.push(last, last + 1, last + 3, last, last + 3, last + 2);
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

export const stage: StageDefinition = {
  id: "M10",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: 3.35, y: 5.8, z: 2.15 }, yaw: Math.PI / 2 },
  sound: { pass: { preset: "clank", pitch: 1.65, gain: 0.35 } },
  create(ctx) {
    const { vertices, indices } = flight();
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    geometry.setIndex(Array.from(indices));
    geometry.computeVertexNormals();
    const screw = new Mesh(geometry, ctx.rt.materials.get("brass"));
    screw.position.set(AXIS.x, AXIS.y, AXIS.z);
    screw.quaternion.copy(ORIENTATION);
    screw.castShadow = true;
    ctx.root.add(screw);
    const shaft = new Mesh(new CylinderGeometry(0.012, 0.012, HEIGHT, 12), ctx.rt.materials.get("steel"));
    shaft.position.copy(AXIS).addScaledVector(DIRECTION, HEIGHT / 2);
    shaft.quaternion.copy(ORIENTATION);
    shaft.castShadow = true;
    ctx.root.add(shaft);
    const inlet: Vec3Like[] = [layout.entry.position, { x: 2.925, y: 5.095, z: 1.7 }];
    for (let i = 1; i <= 6; i++) {
      const a = Math.PI / 2 * i / 6;
      inlet.push({ x: 2.775 + 0.15 * Math.cos(a), y: 5.095 - 0.015 * i / 6, z: 1.7 + 0.175 * Math.sin(a) });
    }
    inlet.push({ x: 2.65, y: 5.03, z: 1.875 });
    const outlet: Vec3Like[] = [{ x: 2.60, y: 6.68, z: 1.875 }, { x: 1.7, y: 6.6, z: 1.875 }, layout.exit.position];
    for (const path of [inlet, outlet]) ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
    const guides: { position: Vector3; rotation: Quaternion; half: Vector3 }[] = [];
    for (const path of [inlet, outlet]) {
      for (let i = 0; i + 1 < path.length; i++) {
        const a = new Vector3().copy(path[i] as Vector3);
        const b = new Vector3().copy(path[i + 1] as Vector3);
        const d = b.clone().sub(a).normalize();
        const side = new Vector3().crossVectors(new Vector3(0, 1, 0), d).normalize();
        const normal = new Vector3().crossVectors(d, side).normalize();
        const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(side, normal, d));
        for (const sign of [-1, 1]) guides.push({
          position: a.clone().add(b).multiplyScalar(0.5).addScaledVector(side, sign * 0.067).addScaledVector(normal, 0.02),
          rotation, half: new Vector3(0.05, 0.07, a.distanceTo(b) / 2),
        });
      }
    }
    const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number): void => {
      guides.push({ position: new Vector3(x, y, z), rotation: new Quaternion(), half: new Vector3(hx, hy, hz) });
    };
    // A 28 mm clear channel keeps each 25 mm marble from orbiting the shaft.
    // Keep the left wall continuous up to discharge: a joint here can eject a marble below the rails.
    // The loading opening is below the right-hand guide.
    box(2.586, 5.8075, 1.875, 0.05, 0.8575, 0.10);
    box(2.69, 5.0, 1.875, 0.073, 0.008, 0.04);
    box(2.714, 5.97, 1.875, 0.05, 0.83, 0.10);
    box(2.65, 5.875, 1.811, 0.10, 0.925, 0.05);
    box(2.65, 5.875, 1.939, 0.10, 0.925, 0.05);
    box(2.14, 6.76, 1.875, 0.64, 0.03, 0.1);
    box(2.025, 6.6, 1.8, 0.525, 0.2, 0.05);
    box(2.025, 6.6, 1.95, 0.525, 0.2, 0.05);
    for (const g of guides) {
      const mesh = new Mesh(new BoxGeometry(g.half.x * 2, g.half.y * 2, g.half.z * 2), ctx.rt.materials.get("glass"));
      mesh.position.copy(g.position);
      mesh.quaternion.copy(g.rotation);
      mesh.castShadow = true;
      ctx.root.add(mesh);
    }
    // Opposed driven rollers absorb discharge kicks and feed the standard port by friction.
    const rollerRadius = 0.04;
    const rollerOrientation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    const rollers = [-1, 1].map(sign => {
      const mesh = new Mesh(new CylinderGeometry(rollerRadius, rollerRadius, 0.07, 24), ctx.rt.materials.get("steel"));
      mesh.position.set(1.65, 6.6 + sign * 0.052, 1.875);
      mesh.quaternion.copy(rollerOrientation);
      mesh.castShadow = true;
      ctx.root.add(mesh);
      return { mesh, sign, body: undefined as RAPIER.RigidBody | undefined };
    });
    let rollerAngle = 0;
    let body: RAPIER.RigidBody;
    let angle = 0;
    let turns = 0;

    return {
      build(world) {
        addRail(ctx.rapier, world, inlet);
        addRail(ctx.rapier, world, outlet);
        body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(AXIS.x, AXIS.y, AXIS.z));
        world.createCollider(ctx.rapier.ColliderDesc.trimesh(vertices, indices, ctx.rapier.TriMeshFlags.FIX_INTERNAL_EDGES)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
        world.createCollider(ctx.rapier.ColliderDesc.cylinder(HEIGHT / 2, 0.012).setTranslation(0, HEIGHT / 2, 0)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
        body.setRotation(ORIENTATION, true);
        body.setAdditionalSolverIterations(2);
        for (const roller of rollers) {
          const p = roller.mesh.position;
          roller.body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z));
          world.createCollider(ctx.rapier.ColliderDesc.cylinder(0.035, rollerRadius).setRotation(rollerOrientation)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), roller.body);
        }
        const fixed = world.createRigidBody(ctx.rapier.RigidBodyDesc.fixed());
        for (const g of guides) world.createCollider(ctx.rapier.ColliderDesc.cuboid(g.half.x, g.half.y, g.half.z)
          .setTranslation(g.position.x, g.position.y, g.position.z).setRotation(g.rotation)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), fixed);
      },
      reset() { angle = 0; turns = 0; rollerAngle = 0; },
      step(dt) {
        rollerAngle = (rollerAngle + 0.75 / rollerRadius * dt) % (4 * Math.PI);
        for (const roller of rollers) roller.body!.setNextKinematicRotation(
          new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -roller.sign * rollerAngle));
        const previous = Math.floor(turns);
        turns += OMEGA * dt / (2 * Math.PI);
        // A full quaternion cycle is two revolutions; keep the collider and mesh poses identical.
        angle = (angle + OMEGA * dt) % (4 * Math.PI);
        body.setNextKinematicRotation(ORIENTATION.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle)));
        if (Math.floor(turns) !== previous) ctx.rt.audio.impulse(AXIS, { preset: "tick", pitch: 0.7, gain: 0.12 });
      },
      sync() {
        screw.quaternion.copy(ORIENTATION).multiply(new Quaternion(0, Math.sin(angle / 2), 0, Math.cos(angle / 2)));
        for (const roller of rollers) roller.mesh.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), -roller.sign * rollerAngle).multiply(rollerOrientation);
      },
      metrics() { return { liftHeight: 1.5, angularSpeed: OMEGA, revolutions: turns }; },
    };
  },
};
