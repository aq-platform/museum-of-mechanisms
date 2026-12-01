import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Group, CylinderGeometry, Quaternion, Vector3 } from "three";
import { Chain, ChainPath } from "../../../lib/parts/chain";
import { Gear } from "../../../lib/parts/gear";
import { SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition, Vec3Like } from "../../types";

const layout = stageLayout("M01");
// Keep the lift near its planned transit time to support the three-minute circuit period.
const SPEED = 0.51;
const BUCKETS = 20;
const wheels = [
  { x: 3.66, y: 0.18, radius: 0.14 },
  { x: 3.66, y: 11.36, radius: 0.14 },
  { x: 3.64, y: 11.36, radius: 0.14 },
  { x: 3.64, y: 0.18, radius: 0.14 },
];
const path = new ChainPath(wheels);
const inlet = Array.from({ length: 9 }, (_, i) => {
  const t = i / 8;
  return { x: 4 - 0.20 * (3 * t * t - 2 * t * t * t), y: 0.3 - 0.02 * t * t, z: 0.7 - 0.34 * t };
});
const outlet = [{ x: 3.70, y: 11.5, z: 0 }, layout.exit.position];
// Open on the discharge side (-x). Marbles enter over the front rim; the right wall pushes them onto the outlet.
const bucketParts = [
  { size: [0.16, 0.008, 0.30], at: [0, -0.004, 0.06] },
  { size: [0.008, 0.07, 0.30], at: [0.084, 0.035, 0.06] },
  { size: [0.16, 0.07, 0.008], at: [0, 0.035, -0.084] },
  { size: [0.16, 0.07, 0.008], at: [0, 0.035, 0.214] },
] as const;

export const stage: StageDefinition = {
  id: "M01",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: 4.3, y: 1.6, z: 0.3 }, yaw: Math.PI / 2 },
  sound: { pass: { preset: "clank", pitch: 0.72, gain: 0.45 } },
  create(ctx) {
    const chain = new Chain(path, { pitch: 0.06, width: 0.018 }, ctx.rt.materials.get("steel"));
    chain.mesh.position.z = -0.13;
    ctx.root.add(chain.mesh);
    const buckets: Group[] = [];
    const bodies: RAPIER.RigidBody[] = [];
    let distance = 0;
    for (let i = 0; i < BUCKETS; i++) {
      const group = new Group();
      for (const part of bucketParts) {
        const mesh = ctx.rt.materials.mesh(new BoxGeometry(...part.size), "brass");
        mesh.position.set(part.at[0], part.at[1], part.at[2]);
        mesh.castShadow = true;
        group.add(mesh);
      }
      const pin = ctx.rt.materials.mesh(new CylinderGeometry(0.008, 0.008, 0.10, 8), "steel");
      pin.rotation.x = Math.PI / 2;
      pin.position.z = -0.09;
      pin.castShadow = true;
      group.add(pin);
      buckets.push(group);
      ctx.root.add(group);
    }
    const sprockets = wheels.map((wheel) => {
      const gear = new Gear({ teeth: 20, module: 0.014 }, ctx.rt.materials.get("steel"), { thickness: 0.03, bore: 0.02 });
      gear.mesh.position.set(wheel.x, wheel.y, -0.13);
      ctx.root.add(gear.mesh);
      return gear;
    });
    for (const rail of [inlet, outlet]) ctx.root.add(railMesh(rail, ctx.rt.materials.get("steel")));

    // Glass guides centre the passenger before the bucket rounds the upper sprocket.
    const guides = ([[0.23, 0.021], [-0.10, -0.021]] as const).map(([bottom, top]) => {
      const direction = new Vector3(0, 1.0, top - bottom);
      const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction.clone().normalize());
      const mesh = ctx.rt.materials.mesh(new BoxGeometry(0.26, direction.length(), 0.008), "glass");
      mesh.position.set(3.8, 10.75, (bottom + top) / 2);
      mesh.quaternion.copy(rotation);
      mesh.castShadow = true;
      ctx.root.add(mesh);
      return { mesh, rotation, height: direction.length() };
    });
    const loadingFloor = ctx.rt.materials.mesh(new BoxGeometry(0.56, 0.008, 0.80), "steel");
    loadingFloor.position.set(3.8, 0.215, 0.30);
    loadingFloor.rotation.x = -Math.atan(0.16);
    loadingFloor.castShadow = true;
    ctx.root.add(loadingFloor);
    const loadingGuide = ctx.rt.materials.mesh(new BoxGeometry(0.008, 0.35, Math.hypot(0.18, 0.41)), "glass");
    loadingGuide.position.set(3.97, 0.32, 0.445);
    loadingGuide.rotation.y = Math.atan2(0.18, 0.41);
    loadingGuide.castShadow = true;
    ctx.root.add(loadingGuide);
    const fixedBoxes = [
      { size: [0.56, 0.35, 0.008], at: [3.8, 0.32, -0.105] },
      { size: [0.008, 0.35, 0.80], at: [3.715, 0.32, 0.3] },
      { size: [0.52, 0.4, 0.008], at: [3.67, 11.45, 0.021] },
      { size: [0.52, 0.4, 0.008], at: [3.67, 11.45, -0.021] },
      { size: [0.008, 11.335, 0.34], at: [3.715, 5.8175, 0.07] },
      { size: [0.008, 11.0, 0.34], at: [3.88, 5.65, 0.07] },
      { size: [0.2, 9.8, 0.008], at: [3.8, 5.35, 0.21] },
      { size: [0.2, 11.0, 0.008], at: [3.8, 5.65, -0.075] },
    ] as const;
    for (const box of fixedBoxes) {
      const mesh = ctx.rt.materials.mesh(new BoxGeometry(...box.size), "glass");
      mesh.position.set(box.at[0], box.at[1], box.at[2]);
      mesh.castShadow = true;
      ctx.root.add(mesh);
    }
    const position = (i: number): Vec3Like => {
      const p = path.pointAt(distance + i * path.length / BUCKETS);
      return { x: p.x, y: p.y, z: 0 };
    };
    const sync = (): void => {
      chain.setOffset(distance);
      sprockets.forEach((gear) => gear.setAngle(distance / 0.14));
      buckets.forEach((mesh, i) => {
        const p = position(i);
        mesh.position.set(p.x, p.y, p.z);
      });
    };
    sync();
    return {
      build(world) {
        bodies.length = 0;
        for (const rail of [inlet, outlet]) addRail(ctx.rapier, world, rail);
        const collider = (size: readonly [number, number, number], at: readonly [number, number, number], body?: RAPIER.RigidBody): void => {
          world.createCollider(ctx.rapier.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2)
            .setTranslation(at[0], at[1], at[2])
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
        };
        world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.28, 0.004, 0.4)
          .setTranslation(3.8, 0.215, 0.30).setRotation(loadingFloor.quaternion)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
        world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.004, 0.175, Math.hypot(0.18, 0.41) / 2)
          .setTranslation(3.97, 0.32, 0.445).setRotation(loadingGuide.quaternion)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
        for (const box of fixedBoxes) collider(box.size, box.at);
        for (const guide of guides) {
          const p = guide.mesh.position;
          world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.13, guide.height / 2, 0.004)
            .setTranslation(p.x, p.y, p.z).setRotation(guide.rotation)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
        }
        for (let i = 0; i < BUCKETS; i++) {
          const p = position(i);
          const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z));
          for (const part of bucketParts) collider(part.size, part.at, body);
          bodies.push(body);
        }
      },
      reset() {
        distance = 0;
        sync();
      },
      step(dt) {
        distance = (distance + SPEED * dt) % path.length;
        bodies.forEach((body, i) => body.setNextKinematicTranslation(position(i)));
      },
      sync,
      metrics: () => ({ chainSpeed: SPEED, liftHeight: layout.exit.position.y - layout.entry.position.y }),
    };
  },
};
