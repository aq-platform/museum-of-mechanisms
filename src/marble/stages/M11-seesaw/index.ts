import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Group, Quaternion, Vector3 } from "three";
import { SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition, Vec3Like } from "../../types";

const plan = stageLayout("M11");
const SPEED = 0.55;
const PIVOT = new Vector3(0.65, 6.24, 2.625);
const TIP = 0.16;

// Horizontal at both ports. The tray occupies the straight middle section.
const controls = [
  new Vector3(1.5, 6.6, 1.875), new Vector3(1.35, 6.6, 1.875),
  new Vector3(1.1, 6.48, 2.1), new Vector3(0.95, 6.3, 2.5),
  new Vector3(0.85, 6.24, 2.625), new Vector3(0.45, 6.24, 2.625),
  new Vector3(0.2, 6.1, 2.625), new Vector3(0, 6.1, 2.625),
];
// Hermite joins keep the feed dogs and rods tangent through each bend.
const knots: Vector3[] = [];
const controlIndices: number[] = [];
for (let i = 0; i < controls.length - 1; i++) {
  controlIndices.push(knots.length);
  const a = controls[i]!;
  const b = controls[i + 1]!;
  const tangent = (j: number): Vector3 => {
    if (j === 0 || j === 1 || j === 4 || j === 5 || j >= 6) return new Vector3(-0.18, 0, 0);
    return controls[j + 1]!.clone().sub(controls[j - 1]!).multiplyScalar(0.5);
  };
  const ta = tangent(i);
  const tb = tangent(i + 1);
  for (let j = 0; j < 12; j++) {
    const t = j / 12;
    knots.push(a.clone().multiplyScalar(2 * t ** 3 - 3 * t ** 2 + 1)
      .addScaledVector(ta, t ** 3 - 2 * t ** 2 + t)
      .addScaledVector(b, -2 * t ** 3 + 3 * t ** 2)
      .addScaledVector(tb, t ** 3 - t ** 2));
  }
}
controlIndices.push(knots.length);
knots.push(controls[controls.length - 1]!);
const startIndex = controlIndices[4]!;
const endIndex = controlIndices[5]!;
const outletIndex = controlIndices[6]!;
const distances = [0];
for (let i = 1; i < knots.length; i++) distances.push(distances[i - 1]! + knots[i]!.distanceTo(knots[i - 1]!));
const length = distances[distances.length - 1]!;
const trayStart = distances[startIndex]!;
const trayEnd = distances[endIndex]!;

/** The fixed path at distance `s`, and the unit direction of the segment it lies on. */
function pathAt(s: number): { p: Vector3; dir: Vector3 } {
  let i = 0;
  while (i < knots.length - 2 && s > distances[i + 1]!) i++;
  const a = knots[i]!;
  const dir = knots[i + 1]!.clone().sub(a).normalize();
  return { p: a.clone().addScaledVector(dir, s - distances[i]!), dir };
}

/** Where the tilted seesaw end pulls the outlet rail away from the fixed path; it fades out towards the outlet. */
function outletShift(s: number): Vector3 {
  if (s <= trayEnd || s >= distances[outletIndex]!) return new Vector3();
  const end = knots[endIndex]!.clone().sub(PIVOT).applyAxisAngle(new Vector3(0, 0, 1), TIP).add(PIVOT);
  return end.sub(knots[endIndex]!).multiplyScalar(1 - (s - trayEnd) / (distances[outletIndex]! - trayEnd));
}

function at(s: number, angle = 0): { p: Vector3; q: Quaternion } {
  const { p, dir } = pathAt(s);
  let heading = dir;
  const shift = outletShift(s);
  if (shift.lengthSq() > 0) {
    // The shifted outlet rail leans differently from the fixed path, so the dog follows its true heading.
    const step = 0.005;
    heading = pathAt(Math.min(s + step, length)).p.add(outletShift(s + step))
      .sub(pathAt(Math.max(s - step, 0)).p.add(outletShift(s - step))).normalize();
  }
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.atan2(heading.z, heading.x))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.asin(heading.y)));
  p.add(shift);
  // The feed dogs ride the seesaw while seated. End rails stay fixed.
  if (s >= trayStart && s <= trayEnd) {
    const tilt = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle);
    p.sub(PIVOT).applyQuaternion(tilt).add(PIVOT);
    q.premultiply(tilt);
  }
  return { p, q };
}

interface Dog {
  body: RAPIER.RigidBody;
  mesh: Group;
  marble: number | null;
  distance: number;
  stop: number;
  batch: number;
  arming: boolean;
  returnTime: number;
  returnFrom: Vector3;
}

/** M11; section 5, R01, R07, R10, R14, R16, R17, R22, R28, R30. */
export const stage: StageDefinition = {
  id: "M11",
  entry: plan.entry,
  exit: plan.exit,
  volumes: plan.volumes,
  holdZones: plan.holdZones,
  plate: { position: { x: 0.8, y: 6.65, z: 2.92 }, yaw: 0 },
  sound: { pass: { preset: "clank", pitch: 1.65, gain: 0.45 } },
  create(ctx) {
    const { rapier, rt, root } = ctx;
    let world: RAPIER.World;
    let tray: RAPIER.RigidBody;
    let latch: RAPIER.RigidBody;
    let dogs: Dog[] = [];
    let phase: "collect" | "tip" | "release" | "return" = "collect";
    let angle = 0;
    let batches = 0;
    let collected = 0;
    let admitted = 0;
    let activeBatch = 0;
    const assigned = new Set<number>();
    const trayMesh = new Group();
    trayMesh.position.copy(PIVOT);
    root.add(trayMesh);

    const box = (parent: Group, size: Vec3Like, position: Vec3Like, material: "steel" | "brass" | "wood" | "glass"): void => {
      const mesh = rt.materials.mesh(new BoxGeometry(size.x, size.y, size.z), material);
      mesh.position.copy(position);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
    };
    const inletRail = controls.slice(0, 2);
    const outletRail = controls.slice(6);
    const guides = knots.slice(controlIndices[1]!, startIndex + 1).map((p) => p.clone().add(new Vector3(0, -0.06, 0)));
    root.add(railMesh(inletRail, rt.materials.get("steel")));
    root.add(railMesh(guides, rt.materials.get("steel")));
    const outlet = knots.slice(endIndex, outletIndex + 1).map((_, i) => at(distances[endIndex + i]! + 0.000001, TIP).p.add(new Vector3(0, -0.06, 0)));
    root.add(railMesh(outlet, rt.materials.get("steel")));
    root.add(railMesh(outletRail, rt.materials.get("steel")));
    const trayPath = [knots[startIndex]!, knots[endIndex]!].map((p) => p.clone().sub(PIVOT).add(new Vector3(0, -0.06, 0)));
    trayMesh.add(railMesh(trayPath, rt.materials.get("steel")));
    box(trayMesh, { x: 0.48, y: 0.018, z: 0.065 }, { x: 0, y: -0.09, z: 0 }, "wood");
    box(trayMesh, { x: 0.08, y: 0.07, z: 0.1 }, { x: 0.18, y: -0.13, z: 0 }, "brass");
    box(root, { x: 0.06, y: 0.2, z: 0.14 }, { x: PIVOT.x, y: 6.1, z: PIVOT.z }, "wood");
    box(root, { x: 0.025, y: 0.025, z: 0.2 }, { x: PIVOT.x, y: PIVOT.y - 0.03, z: PIVOT.z }, "brass");
    const latchMesh = new Group();
    box(latchMesh, { x: 0.022, y: 0.08, z: 0.07 }, { x: 0, y: 0, z: 0 }, "brass");
    latchMesh.position.set(0.44, 6.21, 2.625);
    root.add(latchMesh);

    const collider = (body: RAPIER.RigidBody, size: Vec3Like, p: Vec3Like): void => {
      world.createCollider(rapier.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
        .setTranslation(p.x, p.y, p.z).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
    };
    const move = (dog: Dog): void => {
      const pose = at(dog.distance, angle);
      dog.body.setNextKinematicTranslation(pose.p);
      dog.body.setNextKinematicRotation(pose.q);
    };
    const parked = (i: number): Vector3 => new Vector3(1.3, 6.12, 1.95 + i * 0.08);

    return {
      build(w) {
        world = w;
        addRail(rapier, world, inletRail);
        addRail(rapier, world, guides);
        addRail(rapier, world, outletRail);
        addRail(rapier, world, outlet);
        tray = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(PIVOT.x, PIVOT.y, PIVOT.z));

        addRail(rapier, world, trayPath, {}, tray);
        latch = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(0.44, 6.21, 2.625));
        collider(latch, { x: 0.022, y: 0.08, z: 0.07 }, { x: 0, y: 0, z: 0 });
        // Four sliding feed dogs: brass cheeks restrain longitudinal speed, transparent guards keep the marble visible.
        // They act only through contacts, never through marble velocity/position writes or applied forces.
        dogs = Array.from({ length: plan.capacity }, (_, i) => {
          const mesh = new Group();
          root.add(mesh);
          const p = parked(i);
          mesh.position.copy(p);
          const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z));
          addRail(rapier, world, [{ x: -0.025, y: 0, z: 0 }, { x: 0.025, y: 0, z: 0 }], {}, body);
          mesh.add(railMesh([{ x: -0.025, y: 0, z: 0 }, { x: 0.025, y: 0, z: 0 }], rt.materials.get("steel")));
          const panels = [
            { size: { x: 0.02, y: 0.08, z: 0.08 }, p: { x: -0.033, y: 0.003, z: 0 }, material: "brass" as const },
            { size: { x: 0.02, y: 0.08, z: 0.08 }, p: { x: 0.033, y: 0.003, z: 0 }, material: "brass" as const },
            { size: { x: 0.046, y: 0.08, z: 0.02 }, p: { x: 0, y: 0.003, z: -0.033 }, material: "glass" as const },
            { size: { x: 0.046, y: 0.08, z: 0.02 }, p: { x: 0, y: 0.003, z: 0.033 }, material: "glass" as const },
            { size: { x: 0.046, y: 0.02, z: 0.046 }, p: { x: 0, y: 0.036, z: 0 }, material: "glass" as const },
            { size: { x: 0.046, y: 0.02, z: 0.046 }, p: { x: 0, y: -0.036, z: 0 }, material: "steel" as const },
          ];
          for (const panel of panels) {
            collider(body, panel.size, panel.p);
            box(mesh, panel.size, panel.p, panel.material);
          }
          for (let j = 0; j < body.numColliders(); j++) body.collider(j).setEnabled(false);
          return { body, mesh, marble: null, distance: 0, stop: 0, batch: 0, arming: false, returnTime: 0, returnFrom: p };
        });
      },
      reset() {
        for (const dog of dogs) {
          root.remove(dog.mesh);
          dog.mesh.traverse((o) => { if ("geometry" in o) (o.geometry as BoxGeometry).dispose(); });
        }
        dogs = [];
        phase = "collect";
        angle = 0;
        batches = 0;
        collected = 0;
        admitted = 0;
        activeBatch = 0;
        assigned.clear();
      },
      step(dt) {
        // The inlet escapement engages a dog around an arriving marble on the horizontal standard rail.
        for (const marble of ctx.marbles()) {
          const p = marble.body.translation();
          if (assigned.has(marble.id) || p.x >= 1.49 || p.x < 1.36 || Math.abs(p.y - 6.6) > 0.02 || Math.abs(p.z - 1.875) > 0.015) continue;
          const dog = dogs.find((d) => d.marble === null && d.returnTime === 0);
          if (dog === undefined) continue;
          dog.marble = marble.id;
          for (let i = 0; i < dog.body.numColliders(); i++) dog.body.collider(i).setEnabled(false);
          dog.arming = true;
          dog.distance = 1.5 - p.x;
          dog.stop = trayEnd - 0.08 - (admitted % 3) * 0.095;
          dog.batch = Math.floor(admitted / 3);
          admitted++;
          assigned.add(marble.id);
          const pose = at(dog.distance);
          dog.body.setTranslation(pose.p, true);
          dog.body.setRotation(pose.q, true);
          world.propagateModifiedBodyPositionsToColliders();
        }
        collected = dogs.filter((d) => d.marble !== null && d.batch === activeBatch && d.distance >= d.stop).length;
        if (phase === "collect" && collected === 3) {
          phase = "tip";
          rt.audio.impulse(PIVOT, { preset: "clank", pitch: 0.72, gain: 0.55 });
        }
        if (phase === "tip") {
          angle = Math.min(TIP, angle + dt * 0.8);
          if (angle >= TIP) {
            phase = "release";
            batches++;
          }
        } else if (phase === "return") {
          angle = Math.max(0, angle - dt * 0.8);
          if (angle === 0) {
            phase = "collect";
            activeBatch++;
            collected = 0;
          }
        }
        for (const dog of dogs) {
          if (dog.marble === null) {
            if (dog.returnTime > 0) {
              dog.returnTime = Math.max(0, dog.returnTime - dt);
              const t = 1 - dog.returnTime / 0.25;
              const p = dog.returnFrom.clone().lerp(parked(dogs.indexOf(dog)), t);
              p.y -= 0.12 * Math.sin(Math.PI * t);
              dog.body.setNextKinematicTranslation(p);
            }
            continue;
          }
          if (dog.arming) {
            move(dog);
            dog.arming = false;
            continue;
          }
          for (let i = 0; i < dog.body.numColliders(); i++) dog.body.collider(i).setEnabled(true);
          if (dog.batch > activeBatch) dog.distance = Math.min(trayStart - 0.12, dog.distance + SPEED * dt);
          else if (phase === "collect") dog.distance = Math.min(dog.stop, dog.distance + SPEED * dt);
          else if (phase === "release") dog.distance += SPEED * dt;
          if (dog.distance > length + 0.035) {
            assigned.delete(dog.marble);
            dog.marble = null;
            dog.returnTime = 0.25;
            dog.returnFrom.copy(dog.body.translation());
            // Retract the dog before its return stroke, so it cannot sweep through the discharged group.
            for (let i = 0; i < dog.body.numColliders(); i++) dog.body.collider(i).setEnabled(false);

          } else move(dog);
        }
        if (phase === "release" && dogs.every((d) => d.marble === null || d.batch !== activeBatch)) phase = "return";
        tray.setNextKinematicRotation(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle));
        latch.setNextKinematicTranslation({ x: 0.44, y: 6.21 + (phase === "collect" ? 0 : 0.13), z: 2.625 });
      },
      sync() {
        trayMesh.rotation.z = angle;
        latchMesh.position.copy(latch.translation());
        for (const dog of dogs) {
          dog.mesh.position.copy(dog.body.translation());
          dog.mesh.quaternion.copy(dog.body.rotation());
        }
      },
      metrics: () => ({ collected, batches, angle, ready: phase === "collect", phase }),
    };
  },
};
