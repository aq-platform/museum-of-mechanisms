import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Mesh, Quaternion, Vector3, Matrix4 } from "three";
import { SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition, Vec3Like } from "../../types";

const layout = stageLayout("M10");
const START = new Vector3(2.775, 5.08, 1.875);
const END = new Vector3(1.75, 6.63, 1.875);
const DIRECTION = END.clone().sub(START).normalize();
const AXIS = START.clone().add(new Vector3(0, 0, 0.052));
const ORIENTATION = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.atan2(-DIRECTION.x, DIRECTION.y));
const PITCH = 0.12;
const OMEGA = 2 * Math.PI / 0.24;
const HEIGHT = START.distanceTo(END);

/** A continuous annular flight, with the same triangles used for rendering and contact. */
function flight(): { vertices: Float32Array; indices: Uint32Array } {
  const vertices: number[] = [];
  const indices: number[] = [];
  const count = Math.ceil((HEIGHT + 0.18) / PITCH * 24);
  for (let i = 0; i <= count; i++) {
    const y = (HEIGHT + 0.18) * i / count - 0.18;
    const theta = y / PITCH * 2 * Math.PI;
    for (const offset of [-0.01, 0.01]) {
      for (const r of [0.012, 0.06]) vertices.push(r * Math.cos(theta), y + offset, r * Math.sin(theta));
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
    const outlet: Vec3Like[] = [END, { x: 1.65, y: 6.6, z: 1.875 }, layout.exit.position];
    const climb = [START, END];
    for (const path of [inlet, climb, outlet]) ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
    const guides: { position: Vector3; rotation: Quaternion; half: Vector3 }[] = [];
    for (const path of [inlet, climb, outlet]) {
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
        if (path !== outlet) guides.push({
          position: a.clone().add(b).multiplyScalar(0.5).addScaledVector(normal, -0.0625),
          rotation, half: new Vector3(0.12, 0.05, a.distanceTo(b) / 2),
        });
        if (path !== outlet) guides.push({
          position: a.clone().add(b).multiplyScalar(0.5).addScaledVector(normal, 0.04),
          rotation, half: new Vector3(0.033, 0.004, a.distanceTo(b) / 2),
        });
      }
    }
    for (const sign of [-1, 1]) guides.push({
      position: new Vector3(1.76, 6.65, 1.875 + sign * 0.067),
      rotation: new Quaternion(), half: new Vector3(0.25, 0.13, 0.05),
    });
    guides.push({ position: new Vector3(1.7, 6.724, 1.875), rotation: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.25), half: new Vector3(0.25, 0.05, 0.12) });
    for (const g of guides) {
      const mesh = new Mesh(new BoxGeometry(g.half.x * 2, g.half.y * 2, g.half.z * 2), ctx.rt.materials.get("glass"));
      mesh.position.copy(g.position);
      mesh.quaternion.copy(g.rotation);
      mesh.castShadow = true;
      ctx.root.add(mesh);
    }
    let body: RAPIER.RigidBody;
    let angle = 0;
    let turns = 0;
    let phase = 0;

    return {
      build(world) {
        addRail(ctx.rapier, world, inlet);
        addRail(ctx.rapier, world, outlet);
        body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(AXIS.x, AXIS.y, AXIS.z));
        world.createCollider(ctx.rapier.ColliderDesc.trimesh(vertices, indices).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
        addRail(ctx.rapier, world, climb);
        body.setRotation(ORIENTATION, true);
        for (const g of guides) world.createCollider(ctx.rapier.ColliderDesc.cuboid(g.half.x, g.half.y, g.half.z)
          .setTranslation(g.position.x, g.position.y, g.position.z).setRotation(g.rotation)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
      },
      reset() { angle = 0; turns = 0; phase = 0; },
      step(dt) {
        const previous = Math.floor(turns);
        turns += OMEGA * dt / (2 * Math.PI);
        angle = (angle + OMEGA * dt) % (2 * Math.PI);
        phase += PITCH * OMEGA * dt / (2 * Math.PI);
        if (phase >= PITCH) {
          phase -= PITCH;
          body.setTranslation(new Vector3().copy(body.translation()).addScaledVector(DIRECTION, -PITCH), true);
        }
        body.setNextKinematicTranslation(AXIS.clone().addScaledVector(DIRECTION, phase));
        if (Math.floor(turns) !== previous) ctx.rt.audio.impulse(AXIS, { preset: "tick", pitch: 0.7, gain: 0.12 });
      },
      sync() { screw.quaternion.copy(ORIENTATION).multiply(new Quaternion(0, Math.sin(angle / 2), 0, Math.cos(angle / 2))); },
      metrics() { return { liftHeight: 1.5, angularSpeed: OMEGA, revolutions: turns }; },
    };
  },
};
