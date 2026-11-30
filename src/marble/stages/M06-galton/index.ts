import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, CylinderGeometry, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import { MARBLE, SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageContext, StageDefinition, Vec3Like } from "../../types";

const layout = stageLayout("M06");
const UP = new Vector3(0, 1, 0);
const SLOPE = 0.85;
const NORMAL = new Vector3(-SLOPE, 1, 0).normalize();
const CENTRE_Z = -0.75;
const PITCH = 0.07;
// Leave speed in reserve for rolling losses across the plain rail into M07.
const ROLLER_SURFACE_SPEED = 0.75;
const boardPoint = (s: number, z: number): Vector3 => new Vector3(3.12 - s, 7.99 - SLOPE * s, z);

export const pegs = Array.from({ length: 9 }, (_, row) =>
  Array.from({ length: row + 1 }, (_, col) => boardPoint(0.12 + row * 0.075, CENTRE_Z + (col - row / 2) * PITCH)),
);

interface Slab {
  position: Vector3;
  size: Vector3;
  rotation: Quaternion;
  kind: "steel" | "brass" | "wood" | "glass";
}

/** A closed transparent chute; its bottom is tangent to the marble-centre polyline. */
function chute(path: readonly Vec3Like[], width: number): Slab[] {
  const result: Slab[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = new Vector3().copy(path[i - 1]!);
    const b = new Vector3().copy(path[i]!);
    const dir = b.clone().sub(a).normalize();
    const side = new Vector3().crossVectors(dir, UP).normalize();
    const normal = new Vector3().crossVectors(side, dir).normalize();
    const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(dir, normal, side));
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const length = a.distanceTo(b) + 0.003;
    // These paths have no banking; local y is the upward normal.
    result.push({ position: mid.clone().addScaledVector(normal, -MARBLE.radius - 0.004), size: new Vector3(length, 0.008, width), rotation, kind: "wood" });
    result.push({ position: mid.clone().addScaledVector(normal, 0.019), size: new Vector3(length, 0.004, width), rotation, kind: "glass" });
    for (const sign of [-1, 1]) {
      result.push({ position: mid.clone().addScaledVector(side, sign * (width / 2 + 0.003)), size: new Vector3(length, 0.04, 0.006), rotation, kind: "brass" });
    }
  }
  return result;
}

function create(ctx: StageContext) {
  const slabs: Slab[] = [];
  const addSlab = (slab: Slab): void => {
    slabs.push(slab);
    const mesh = ctx.rt.materials.mesh(new BoxGeometry(slab.size.x, slab.size.y, slab.size.z), slab.kind);
    mesh.position.copy(slab.position);
    mesh.quaternion.copy(slab.rotation);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    ctx.root.add(mesh);
  };
  const inlet: Vec3Like[] = [layout.entry.position,
    { x: 2.925, y: 8.1, z: -0.08 },
    { x: 3.06, y: 8.07, z: -0.3 },
    { x: 3.24, y: 8.04, z: -0.55 },
    { x: 3.24, y: 8.025, z: -0.7 },
    { x: 3.18, y: 8.01, z: CENTRE_Z }, boardPoint(0, CENTRE_Z)];
  chute(inlet, 0.035).forEach(addSlab);
  // Standard rods at both interfaces share the framework's port cross-section.
  const entryRail = [layout.entry.position, inlet[1]!];
  const exitRail = [{ x: 1.975, y: 6.9, z: -0.08 }, layout.exit.position];
  ctx.root.add(railMesh(entryRail, ctx.rt.materials.get("steel")), railMesh(exitRail, ctx.rt.materials.get("steel")));

  const boardRotation = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.atan(SLOPE));
  const boardLength = 0.92 * Math.sqrt(1 + SLOPE ** 2);
  addSlab({ position: boardPoint(0.46, CENTRE_Z).addScaledVector(NORMAL, -0.0175), size: new Vector3(boardLength, 0.01, 0.7), rotation: boardRotation, kind: "wood" });
  addSlab({ position: boardPoint(0.46, CENTRE_Z).addScaledVector(NORMAL, 0.018), size: new Vector3(boardLength, 0.004, 0.7), rotation: boardRotation, kind: "glass" });
  for (const z of [CENTRE_Z - 0.353, CENTRE_Z + 0.353]) {
    addSlab({ position: boardPoint(0.46, z), size: new Vector3(boardLength, 0.04, 0.006), rotation: boardRotation, kind: "brass" });
  }
  // Ten open-bottom bins: dividers end before the hopper narrows, leaving clearance for the outer bins.
  for (let bin = 0; bin <= 10; bin++) {
    addSlab({ position: boardPoint(0.84, CENTRE_Z + (bin - 5) * PITCH), size: new Vector3(0.10 * Math.sqrt(1 + SLOPE ** 2), 0.04, 0.004), rotation: boardRotation, kind: "brass" });
  }
  const pegRotation = new Quaternion().setFromUnitVectors(UP, NORMAL);
  for (const row of pegs) for (const point of row) {
    const mesh = ctx.rt.materials.mesh(new CylinderGeometry(0.009, 0.009, 0.035, 12), "brass");
    mesh.position.copy(point);
    mesh.quaternion.copy(pegRotation);
    mesh.castShadow = true;
    ctx.root.add(mesh);
  }
  // The widened hopper mouth clears the bin walls; its floor steps down from the board to avoid a raised lip.
  const hopper = [boardPoint(0.92, CENTRE_Z - 0.38), boardPoint(0.92, CENTRE_Z + 0.38),
    new Vector3(1.9925, 6.915, -0.4), new Vector3(1.9575, 6.915, -0.4)];
  const hulls: Float32Array[] = [];
  for (const triangle of [[0, 1, 2], [0, 2, 3]]) for (const cover of [false, true]) {
    const vertices: number[] = [];
    for (const offset of [-0.004, 0.004]) for (const index of triangle) {
      const p = hopper[index]!;
      vertices.push(p.x, p.y + (cover ? 0.10 : -0.022) + offset, p.z);
    }
    const points = new Float32Array(vertices);
    hulls.push(points);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
    geometry.setIndex([0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3, 5]);
    geometry.computeVertexNormals();
    geometry.setAttribute("uv", new Float32BufferAttribute(vertices.flatMap((_, i) => i % 3 === 0 ? [vertices[i]!, vertices[i + 2]!] : []), 2));
    const mesh = ctx.rt.materials.mesh(geometry, cover ? "glass" : "wood");
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    ctx.root.add(mesh);
  }
  for (const [from, to] of [[0, 3], [1, 2]]) {
    const a = hopper[from!]!;
    const b = hopper[to!]!;
    const side = new Vector3(b.z - a.z, 0, a.x - b.x).normalize();
    const points: Vector3[] = [];
    for (const p of [a, b]) for (const height of [-0.025, 0.14]) for (const sign of [-1, 1]) {
      points.push(p.clone().addScaledVector(side, sign * 0.003).add(new Vector3(0, height, 0)));
    }
    const geometry = new ConvexGeometry(points);
    hulls.push(new Float32Array(geometry.getAttribute("position").array));
    const mesh = ctx.rt.materials.mesh(geometry, "brass");
    mesh.castShadow = true;
    ctx.root.add(mesh);
  }
  // Leave the settling section open above so descending marbles cannot catch the edge of a low roof.
  chute([{ x: 1.975, y: 6.9, z: -0.4 }, layout.exit.position], 0.035).filter(s => s.kind !== "glass").forEach(addSlab);

  const bars: Mesh[] = [];
  for (let bin = 0; bin < 10; bin++) {
    const bar = ctx.rt.materials.mesh(new BoxGeometry(0.008, 1, 0.047), "brass");
    bar.position.set(3.3, 7.15, CENTRE_Z + (bin - 4.5) * PITCH);
    bar.castShadow = true;
    bars.push(bar);
    ctx.root.add(bar);
  }
  const histogram = Array<number>(10).fill(0);
  const counted = new Set<number>();
  const rollers: { body?: RAPIER.RigidBody; mesh: Mesh; z: number; top: boolean }[] = [];
  // A 1 mm preload provides traction. The last roller ends before the shared port plane.
  for (let i = 0; i < 10; i++) for (const top of [false, true]) {
    const mesh = ctx.rt.materials.mesh(new CylinderGeometry(0.03, 0.03, 0.055, 12), "steel");
    mesh.rotation.z = Math.PI / 2;
    mesh.position.set(1.975, 6.9 + (top ? 1 : -1) * (MARBLE.radius + 0.029), -0.26 + i * 0.025);
    mesh.castShadow = true;
    ctx.root.add(mesh);
    rollers.push({ mesh, z: mesh.position.z, top });
  }
  const sync = (): void => {
    const maximum = Math.max(1, ...histogram);
    bars.forEach((bar, i) => {
      const height = 0.001 + 0.4 * histogram[i]! / maximum;
      bar.scale.y = height;
      bar.position.y = 7.15 + height / 2;
    });
    for (const roller of rollers) if (roller.body) roller.mesh.quaternion.copy(roller.body.rotation());
  };
  sync();
  return {
    build(world: RAPIER.World) {
      addRail(ctx.rapier, world, entryRail);
      addRail(ctx.rapier, world, exitRail);
      for (const points of hulls) {
        world.createCollider(ctx.rapier.ColliderDesc.convexHull(points)!.setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
      }
      for (const slab of slabs) {
        world.createCollider(ctx.rapier.ColliderDesc.cuboid(slab.size.x / 2, slab.size.y / 2, slab.size.z / 2)
          .setTranslation(slab.position.x, slab.position.y, slab.position.z).setRotation(slab.rotation)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
      }
      for (const row of pegs) for (const p of row) {
        world.createCollider(ctx.rapier.ColliderDesc.cylinder(0.0175, 0.009).setTranslation(p.x, p.y, p.z)
          .setRotation(pegRotation).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
      }
      for (const roller of rollers) {
        const y = 6.9 + (roller.top ? 1 : -1) * (MARBLE.radius + 0.029);
        const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicVelocityBased()
          .setTranslation(1.975, y, roller.z).setRotation(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2)));
        world.createCollider(ctx.rapier.ColliderDesc.cylinder(0.0275, 0.03)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
        body.setAngvel({ x: (roller.top ? -1 : 1) * ROLLER_SURFACE_SPEED / 0.03, y: 0, z: 0 }, true);
        roller.body = body;
      }
    },
    step() {
      for (const { id, body } of ctx.marbles()) {
        const p = body.translation();
        if (p.x > 2.8) counted.delete(id);
        if (p.x < 2.32 && p.x > 2.2 && p.y > 7.25 && p.y < 7.5 && p.z > -1.11 && p.z < -0.39 && !counted.has(id)) {
          const bin = Math.max(0, Math.min(9, Math.floor((p.z - CENTRE_Z) / PITCH + 5)));
          histogram[bin]!++;
          counted.add(id);
          ctx.rt.audio.impulse(p, { preset: "tick", pitch: 1.3 + bin * 0.07, gain: 0.3 });
        }
      }
    },
    sync,
    reset() { histogram.fill(0); counted.clear(); sync(); },
    metrics: () => ({ rows: pegs.length, bins: histogram.length, histogram: [...histogram], arrivals: histogram.reduce((a, b) => a + b, 0) }),
  };
}

/** M06; spec section 5, R01, R07, R10, R14, R16, R17, R22, R28, R30. */
export const stage: StageDefinition = {
  id: "M06", entry: layout.entry, exit: layout.exit, volumes: layout.volumes,
  plate: { position: { x: 3.35, y: 8.2, z: -0.6 }, yaw: Math.PI / 2 },
  sound: { pass: { preset: "chime", pitch: 1.45, gain: 0.4 } },
  create,
};
