import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, SphereGeometry, Vector3 } from "three";
import type { Material } from "three";
import type { Runtime } from "../../../core/runtime";
import { MARBLE } from "../../constants";
import { RAIL_SEAT, railMesh } from "../../rail";
import type { Vec3Like } from "../../types";
import { TRAY_HALF_WIDTH, guardWalls, trayPitch, trayWalls } from "./colliders";
import type { Wall } from "./colliders";
import { PENDULUM, armAngle } from "./gate";
import type { PendulumFrame } from "./gate";
import { ENTRY } from "./track";
import type { Track } from "./track";

/** What M09 looks like: steel rails, a wooden tray and base, brass guards, posts, beam and pendulums. */

const BASE_Y = 4.96;
const BOB_RADIUS = 0.022;
/** How far down the arm, from the pivot, the brass bob sits. */
const BOB_FRACTION = 0.7;

export interface GateView {
  /** Poses the pendulums for time `t`. */
  pose(t: number, phase: number): void;
}

function solid(mesh: Mesh | InstancedMesh, receive = false): void {
  mesh.castShadow = true;
  mesh.receiveShadow = receive;
}

/** One instanced box mesh for a set of walls. */
function wallMesh(walls: readonly Wall[], material: Material): InstancedMesh {
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, walls.length);
  const matrix = new Matrix4();
  const position = new Vector3();
  const rotation = new Quaternion();
  const scale = new Vector3();
  walls.forEach((w, i) => {
    const dx = w.to.x - w.from.x;
    const dz = w.to.z - w.from.z;
    position.set((w.from.x + w.to.x) / 2, w.y, (w.from.z + w.to.z) / 2);
    rotation.setFromAxisAngle(new Vector3(0, 1, 0), -Math.atan2(dz, dx));
    scale.set(Math.hypot(dx, dz) + 0.008, 2 * w.halfHeight, 2 * w.halfThickness);
    mesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
  });
  mesh.instanceMatrix.needsUpdate = true;
  solid(mesh);
  return mesh;
}

/** Thin posts from the base to points under the rail. */
function posts(points: readonly Vec3Like[], material: Material, name: string): InstancedMesh {
  const mesh = new InstancedMesh(new CylinderGeometry(0.004, 0.004, 1, 8), material, points.length);
  const matrix = new Matrix4();
  const position = new Vector3();
  const scale = new Vector3();
  points.forEach((p, i) => {
    const top = p.y - RAIL_SEAT - 0.004;
    position.set(p.x, (top + BASE_Y) / 2, p.z);
    scale.set(1, top - BASE_Y, 1);
    mesh.setMatrixAt(i, matrix.compose(position, new Quaternion(), scale));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.name = name;
  solid(mesh);
  return mesh;
}

export function buildView(rt: Runtime, root: Group, track: Track, frame: PendulumFrame): GateView {
  const brass = rt.materials.get("brass");
  const steel = rt.materials.get("steel");
  const wood = rt.materials.get("wood");

  root.add(railMesh(track.upper, steel), railMesh(track.lower, steel, { bank: track.lowerBank }));

  // The base board under everything, with posts holding the rails up.
  const xs = track.lower.map((p) => p.x);
  const baseX0 = ENTRY.position.x - 0.12;
  const baseX1 = Math.max(...xs) + 0.12;
  const base = new Mesh(new BoxGeometry(baseX1 - baseX0, 0.02, 1.4), wood);
  base.position.set((baseX0 + baseX1) / 2, BASE_Y - 0.01, 0.8);
  base.name = "base";
  solid(base, true);
  root.add(base);
  const lower = track.lower;
  const supports = lower.filter((_, i) => i % 6 === 0 && i + 1 < lower.length);
  root.add(posts([...supports, track.upper[1] as Vec3Like], brass, "rail posts"));

  // The tray: a wooden floor that falls towards the rail, and its walls.
  const { start, end } = track.tray;
  const middle = (start + end) / 2;
  const pitch = trayPitch(track);
  const floor = new Mesh(new BoxGeometry(2 * TRAY_HALF_WIDTH, 0.01, (end - start) / Math.cos(pitch)), wood);
  floor.position.set(ENTRY.position.x, track.trayY(middle) - MARBLE.radius - 0.005, middle);
  floor.rotation.x = pitch;
  floor.name = "tray floor";
  solid(floor, true);
  root.add(floor);
  root.add(wallMesh(trayWalls(track), wood));
  root.add(wallMesh(guardWalls(track), brass));

  // The beam the pendulums hang from, on two brass posts.
  const { dx, dz } = frame;
  const first = frame.pivots[0] as Vec3Like;
  const last = frame.pivots[frame.pivots.length - 1] as Vec3Like;
  const beamLength = Math.hypot(last.x - first.x, last.z - first.z) + 0.16;
  const beam = new Mesh(new BoxGeometry(beamLength, 0.012, 0.016), brass);
  beam.position.set((first.x + last.x) / 2, first.y + 0.012, (first.z + last.z) / 2);
  beam.rotation.y = -Math.atan2(dz, dx);
  beam.name = "pendulum beam";
  solid(beam);
  root.add(beam);
  for (const sign of [-1, 1]) {
    const cx = (first.x + last.x) / 2 + (sign * (beamLength / 2 - 0.01) * dx);
    const cz = (first.z + last.z) / 2 + (sign * (beamLength / 2 - 0.01) * dz);
    const height = first.y + 0.012 - BASE_Y;
    const post = new Mesh(new CylinderGeometry(0.006, 0.006, height, 10), brass);
    post.position.set(cx, BASE_Y + height / 2, cz);
    post.name = "beam post";
    solid(post);
    root.add(post);
  }

  // The pendulums: a brass arm, a brass tip and a lens-shaped bob. They turn about the gate direction.
  const axis = new Vector3(dx, 0, dz);
  const pendulums = frame.pivots.map((pivot, i) => {
    const group = new Group();
    group.name = `pendulum ${i + 1}`;
    group.position.set(pivot.x, pivot.y, pivot.z);
    const arm = new Mesh(new CylinderGeometry(PENDULUM.tip, PENDULUM.tip, PENDULUM.length, 8), brass);
    arm.position.y = -PENDULUM.length / 2;
    const tip = new Mesh(new SphereGeometry(PENDULUM.tip, 10, 8), brass);
    tip.position.y = -PENDULUM.length;
    const bob = new Mesh(new SphereGeometry(BOB_RADIUS, 16, 10), brass);
    bob.scale.y = 0.45;
    bob.position.y = -PENDULUM.length * BOB_FRACTION;
    const pin = new Mesh(new SphereGeometry(0.008, 12, 8), brass);
    for (const m of [arm, tip, bob, pin]) {
      solid(m);
      group.add(m);
    }
    root.add(group);
    return group;
  });

  return {
    pose(t, phase) {
      pendulums.forEach((group, i) => {
        group.quaternion.setFromAxisAngle(axis, armAngle(i, t, phase));
      });
    },
  };
}
