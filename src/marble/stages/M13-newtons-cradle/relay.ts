import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, CylinderGeometry, Mesh, Quaternion, SphereGeometry, Vector3 } from "three";
import { createGripView } from "./grip-view";
import { closeGrip } from "./grip";
import { MARBLE, SURFACE } from "../../constants";
import { addRail, railMesh } from "../../rail";
import type { StageContext, StageInstance, Vec3Like } from "../../types";

const Y = 5.4;
const Z = 1.875;
const R = 0.0175;
const LENGTH = 0.14;
const OUTLET_SPEED = 0.65;
const FIRST = -1.92;
const PICKUP = { x: -1.875, y: Y, z: Z };
export const WAITING = { x: -2.09, y: Y, z: Z };
const inlet = [{ x: -1.5, y: Y, z: Z }, PICKUP];
const outlet: Vec3Like[] = [WAITING];
outlet.push({ x: -2.15, y: Y, z: Z });
for (let i = 1; i <= 12; i++) {
  const a = i * Math.PI / 12;
  outlet.push({ x: -2.15 - 0.07 * Math.sin(a), y: Y, z: 1.805 + 0.07 * Math.cos(a) });
}
outlet.push({ x: -1.91, y: Y, z: 1.735 });
for (let i = 1; i <= 6; i++) {
  const a = i * Math.PI / 12;
  outlet.push({ x: -1.91 + 0.035 * Math.sin(a), y: Y, z: 1.7 + 0.035 * Math.cos(a) });
}
outlet.push({ x: -1.875, y: Y, z: 1.5 });
const outletLength = outlet.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - outlet[i].x, p.z - outlet[i].z), 0);
function outletPoint(distance: number): { p: Vec3Like; yaw: number } {
  let left = distance;
  for (let i = 0; i + 1 < outlet.length; i++) {
    const a = outlet[i], b = outlet[i + 1];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (left <= length || i === outlet.length - 2) {
      return { p: { x: a.x + (b.x - a.x) * left / length, y: Y, z: a.z + (b.z - a.z) * left / length }, yaw: -Math.atan2(b.z - a.z, b.x - a.x) };
    }
    left -= length;
  }
  throw new Error("M13 outlet needs two points");
}

/** Impacts, rails and the cups' physical grips drive the marbles; their body poses are read only. */
export function createRelay(ctx: StageContext): StageInstance {
  const { rapier: r, rt, root } = ctx;
  const inputView = createGripView(ctx);
  const outletView = createGripView(ctx);
  const buildMeshes: Mesh[] = [];
  let building = false;
  const balls: RAPIER.RigidBody[] = [];
  const ballMeshes: Mesh[] = [];
  const strings: Mesh[] = [];
  const moving: { body: RAPIER.RigidBody; mesh: Mesh; offset?: Vec3Like }[] = [];
  let pawl: RAPIER.RigidBody;
  let feedX = 0;
  let feedPrepared = false;
  let lid: RAPIER.RigidBody;
  let cup: RAPIER.RigidBody;
  let back: RAPIER.RigidBody;
  let lip: RAPIER.RigidBody;
  let gate: RAPIER.RigidBody;
  let cheek: RAPIER.RigidBody;
  let seatBack: RAPIER.RigidBody;
  let stop: RAPIER.RigidBody;
  let dog: RAPIER.RigidBody;
  let outletAge = 10;
  let outletTarget = -1;
  let outletGrip: RAPIER.ImpulseJoint | null = null;
  let inputGrip: RAPIER.ImpulseJoint | null = null;
  let destination = { ...WAITING };
  let age = 0;
  let phase: "ready" | "strike" | "transfer" | "return" = "ready";
  let arriving = -1;
  let waiting = 0;
  let relays = 0;
  let farHits = 0;
  let struck = false;
  let nearStruck = false;
  let nearHits = 0;
  const pulse = Array<boolean>(5).fill(false);
  let maxSwing = 0;
  let world: RAPIER.World;

  const mesh = (geometry: BoxGeometry | SphereGeometry | CylinderGeometry, material: "steel" | "brass" | "wood" | "glass", p: Vec3Like): Mesh => {
    const m = rt.materials.mesh(geometry, material);
    m.position.set(p.x, p.y, p.z);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
    if (building) buildMeshes.push(m);
    return m;
  };
  root.add(railMesh(inlet, rt.materials.get("steel")), railMesh(outlet, rt.materials.get("steel")));
  mesh(new BoxGeometry(0.9, 0.018, 0.5), "wood", { x: -2, y: Y - 0.11, z: 1.8 });
  mesh(new BoxGeometry(0.22, 0.012, 0.012), "brass", { x: -1.99, y: Y + LENGTH, z: Z });
  for (const x of [-1.885, -2.095]) {
    mesh(new BoxGeometry(0.012, LENGTH + 0.07, 0.012), "brass", { x, y: Y + 0.035, z: Z - 0.055 });
    mesh(new BoxGeometry(0.012, 0.012, 0.11), "brass", { x, y: Y + LENGTH, z: Z });
  }
  mesh(new BoxGeometry(0.37, 0.1, 0.004), "glass", { x: -2, y: Y - 0.025, z: Z + 0.12 });
  for (let i = 0; i < 5; i++) {
    const x = FIRST - i * 2 * R;
    ballMeshes.push(mesh(new SphereGeometry(R, 20, 12), "steel", { x, y: Y, z: Z }));
    strings.push(mesh(new CylinderGeometry(0.0008, 0.0008, 1, 6), "brass", { x, y: Y + LENGTH / 2, z: Z }));
  }

  const surface = (d: RAPIER.ColliderDesc): RAPIER.ColliderDesc => d.setFriction(SURFACE.friction).setRestitution(SURFACE.restitution);
  const block = (p: Vec3Like, size: Vec3Like, kind: "brass" | "glass" = "brass"): RAPIER.RigidBody => {
    const body = world.createRigidBody(r.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z));
    world.createCollider(surface(r.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)), body);
    moving.push({ body, mesh: mesh(new BoxGeometry(size.x, size.y, size.z), kind, p) });
    return body;
  };
  const drawPart = (body: RAPIER.RigidBody, hx: number, hy: number, hz: number, x: number, y: number, z: number): void => {
    const m = mesh(new BoxGeometry(hx * 2, hy * 2, hz * 2), hy < 0.003 ? "brass" : "glass", body.translation());
    moving.push({ body, mesh: m, offset: { x, y, z } });
  };
  const move = (body: RAPIER.RigidBody, p: Vec3Like): void => body.setNextKinematicTranslation(p);
  const lerp = (a: Vec3Like, b: Vec3Like, t: number): Vec3Like => ({
    x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t,
  });
  const cupAt = (p: Vec3Like, open: boolean): void => {
    move(cup, p);
    move(lid, { x: p.x, y: phase === "return" ? Y + 0.065 : p.y + MARBLE.radius + 0.004, z: p.z });
    const jaw = phase === "transfer" || phase === "return" ? 0.03 : 0.021;
    move(back, { x: p.x + jaw, y: p.y + (phase === "ready" ? -0.06 : 0), z: p.z });
    move(lip, { x: p.x - jaw, y: p.y + (open ? -0.055 : 0), z: p.z });
  };

  return {
    build(w) {
      world = w;
      balls.length = 0;
      outletGrip = null;
      inputGrip = null;
      // Reset rebuilds physics; keep the existing procedural meshes.
      for (const m of buildMeshes) { root.remove(m); m.geometry.dispose(); }
      buildMeshes.length = 0;
      moving.length = 0;
      building = true;
      addRail(r, w, inlet);
      pawl = block({ x: -1.75, y: Y - 0.06, z: Z }, { x: 0.002, y: 0.03, z: 0.008 });
      for (const side of [-1, 1]) {
        const p = { x: -1.69, y: Y, z: Z + side * 0.022 };
        w.createCollider(surface(r.ColliderDesc.cuboid(0.19, 0.025, 0.002).setTranslation(p.x, p.y, p.z)));
        mesh(new BoxGeometry(0.38, 0.05, 0.004), "glass", p);
      }
      // Leave more than one marble radius clear of the entry plane so the low roof cannot
      // brake an upstream marble before its centre crosses the shared port.
      const roof = { x: -1.685, y: Y + 0.018, z: Z };
      w.createCollider(surface(r.ColliderDesc.cuboid(0.17, 0.002, 0.024).setTranslation(roof.x, roof.y, roof.z)));
      mesh(new BoxGeometry(0.34, 0.004, 0.048), "glass", roof);
      addRail(r, w, outlet);
      // Open guide cheeks keep the short, tight outlet bend on the standard rail.
      for (let i = 0; i + 1 < outlet.length; i++) {
        const a = outlet[i], b = outlet[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const length = Math.hypot(dx, dz);
        const yaw = -Math.atan2(dz, dx);
        const floor = { x: (a.x + b.x) / 2, y: Y - 0.0185, z: (a.z + b.z) / 2 };
        const floorQ = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
        w.createCollider(surface(r.ColliderDesc.cuboid(length / 2 + 0.002, 0.004, 0.035).setTranslation(floor.x, floor.y, floor.z).setRotation(floorQ)));
        mesh(new BoxGeometry(length + 0.004, 0.008, 0.07), "brass", floor).quaternion.set(floorQ.x, floorQ.y, floorQ.z, floorQ.w);
        const roof = { x: (a.x + b.x) / 2, y: Y + 0.018, z: (a.z + b.z) / 2 };
        const roofQ = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
        w.createCollider(surface(r.ColliderDesc.cuboid(length / 2 + 0.002, 0.002, 0.035).setTranslation(roof.x, roof.y, roof.z).setRotation(roofQ)));
        mesh(new BoxGeometry(length + 0.004, 0.004, 0.07), "glass", roof).quaternion.set(roofQ.x, roofQ.y, roofQ.z, roofQ.w);
        const guideOffset = 0.032;
        for (const side of [-1, 1]) {
          if (i === 0 && side === -1) continue;
          const p = { x: (a.x + b.x) / 2 - side * dz / length * guideOffset, y: Y, z: (a.z + b.z) / 2 + side * dx / length * guideOffset };
          const q = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
          w.createCollider(surface(r.ColliderDesc.cuboid(length / 2 + 0.003, 0.025, 0.002).setTranslation(p.x, p.y, p.z).setRotation(q)));
          mesh(new BoxGeometry(length + 0.006, 0.05, 0.004), "glass", p).quaternion.set(q.x, q.y, q.z, q.w);
        }
      }
      const frame = w.createRigidBody(r.RigidBodyDesc.fixed());
      for (let i = 0; i < 5; i++) {
        const x = FIRST - i * 2 * R;
        const body = w.createRigidBody(r.RigidBodyDesc.dynamic().setTranslation(x, Y, Z).setLinearDamping(4).setAngularDamping(4).setCcdEnabled(true).setCanSleep(false));
        w.createCollider(surface(r.ColliderDesc.ball(R)).setDensity(7850).setCollisionGroups(0x00020003), body);
        w.createImpulseJoint(r.JointData.revolute({ x, y: Y + LENGTH, z: Z }, { x: 0, y: LENGTH, z: 0 }, { x: 0, y: 0, z: 1 }), frame, body, true);
        balls.push(body);
      }
      cup = block(PICKUP, { x: 0.044, y: 0.004, z: 0.044 });
      // The cup body's origin is the carried marble centre; its floor and three walls are local colliders.
      w.removeCollider(cup.collider(0), false);
      const part = (hx: number, hy: number, hz: number, x: number, y: number, z: number): void => {
        w.createCollider(surface(r.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z)), cup);
        if (z !== 0) drawPart(cup, hx, hy, hz, x, y, z);
      };
      part(0.023, 0.002, 0.023, 0, -MARBLE.radius - 0.002, 0);
      lid = block({ ...PICKUP, y: Y + MARBLE.radius + 0.004 }, { x: 0.046, y: 0.004, z: 0.046 }, "glass");
      back = block({ x: PICKUP.x + 0.021, y: Y - 0.06, z: Z }, { x: 0.004, y: 0.036, z: 0.046 });
      part(0.023, 0.018, 0.002, 0, 0, -0.021);
      part(0.023, 0.018, 0.002, 0, 0, 0.021);
      // Match the floor mesh to its local collider.
      const floorView = moving.find((m) => m.body === cup)!;
      floorView.mesh.geometry.dispose();
      floorView.mesh.geometry = new BoxGeometry(0.046, 0.004, 0.046);
      floorView.offset = { x: 0, y: -MARBLE.radius - 0.002, z: 0 };
      lip = block({ x: PICKUP.x - 0.021, y: Y, z: Z }, { x: 0.004, y: 0.036, z: 0.046 });
      gate = block({ x: -1.83, y: Y - 0.06, z: Z }, { x: 0.005, y: 0.035, z: 0.04 });
      cheek = block({ x: WAITING.x - 0.025, y: Y, z: Z + 0.021 }, { x: 0.085, y: 0.05, z: 0.004 });
      seatBack = block({ x: WAITING.x + 0.016, y: Y, z: Z }, { x: 0.004, y: 0.035, z: 0.04 });
      // The symmetric seat keeps the waiting marble within the far pendulum's reach.
      stop = block({ x: WAITING.x - 0.016, y: Y, z: Z }, { x: 0.004, y: 0.035, z: 0.04 });
      dog = block({ x: WAITING.x + 0.02, y: Y - 0.06, z: Z }, { x: 0.005, y: 0.025, z: 0.04 });
      const dogPart = (hx: number, hy: number, hz: number, x: number, y: number, z: number): void => {
        w.createCollider(surface(r.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z)), dog);
        drawPart(dog, hx, hy, hz, x, y, z);
      };
      dogPart(0.022, 0.002, 0.022, 0.02, -0.0145, 0);
      dogPart(0.022, 0.018, 0.002, 0.02, 0, -0.021);
      dogPart(0.022, 0.018, 0.002, 0.02, 0, 0.021);
      dogPart(0.002, 0.018, 0.022, 0.042, 0, 0);
      building = false;
    },
    reset() {
      phase = "ready";
      outletAge = 10;
      outletTarget = -1;
      outletGrip = inputGrip = null;
      destination = { ...WAITING };
      age = 0;
      arriving = -1;
      waiting = 0;
      relays = farHits = nearHits = 0;
      struck = nearStruck = false;
      pulse.fill(false);
      maxSwing = 0;
      feedX = 0;
      feedPrepared = false;
    },
    step(dt) {
      const marbles = ctx.marbles();
      age += dt;
      outletAge += dt;
      move(cheek, { x: WAITING.x - 0.025, y: Y + ((phase === "transfer" && age > 0.5 || phase === "return" && age < 0.08) ? -0.08 : 0), z: Z + 0.021 });
      if (outletAge < 0.025 + (outletLength + 0.012) / OUTLET_SPEED) {
        const { p, yaw } = outletPoint(Math.max(0, outletAge - 0.025) * OUTLET_SPEED - 0.022);
        dog.setNextKinematicRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
        move(dog, p);
        if (outletGrip === null && outletAge >= 0.016 && dog.translation().y > Y - 0.005) {
          const target = marbles.find((m) => m.id === outletTarget);
          if (target) outletGrip = closeGrip(r, world, dog, target.body);
        }
      } else {
        if (outletGrip?.isValid()) world.removeImpulseJoint(outletGrip, true);
        outletGrip = null;
        const p = dog.translation();
        // Lower the open carrier before returning it beneath the rail.
        if (p.y > Y - 0.055) move(dog, { ...p, y: Y - 0.06 });
        else {
          move(dog, { x: WAITING.x + 0.02, y: Y - 0.06, z: Z });
          dog.setNextKinematicRotation({ x: 0, y: 1, z: 0, w: 0 });
        }
      }
      balls.forEach((b, i) => { maxSwing = Math.max(maxSwing, Math.abs(b.translation().x - (FIRST - i * 2 * R))); });
      if (phase === "ready") {
        cupAt(PICKUP, false);
        const queued = marbles.filter((m) => m.id !== waiting && Math.abs(m.body.translation().z - Z) < 0.015 && Math.abs(m.body.translation().y - Y) < 0.02 && m.body.translation().x < -1.514 && m.body.translation().x > PICKUP.x).sort((a, b) => a.body.translation().x - b.body.translation().x)[0];
        if (queued) {
          if (feedX === 0) {
            feedX = queued.body.translation().x + 0.0125;
            feedPrepared = false;
            move(pawl, { x: feedX, y: Y - 0.06, z: Z });
          } else if (!feedPrepared) {
            move(pawl, { x: feedX, y: Y - 0.02, z: Z });
            feedPrepared = true;
          } else {
            feedX -= dt * 0.5;
            move(pawl, { x: feedX, y: Y - 0.02, z: Z });
          }
        }
        const marble = marbles.find(({ id, body }) => id !== waiting && Math.abs(body.translation().z - Z) < 0.02 && Math.abs(body.translation().y - Y) < 0.025 && body.translation().x < PICKUP.x && body.translation().x > PICKUP.x - 0.035);
        if (marble) {
          move(pawl, { x: feedX, y: Y - 0.06, z: Z });
          feedX = 0;
          arriving = marble.id;
          struck = false;
          nearStruck = false;
          pulse.fill(false);
          phase = "strike";
          age = 0;
          move(gate, { x: -1.83, y: Y, z: Z });
          move(seatBack, { x: WAITING.x + 0.016, y: Y - 0.06, z: Z });
        }
      } else if (phase === "strike") {
        // The transfer cup's back drives the captured arrival into the near pendulum.
        cupAt({ x: PICKUP.x - Math.min(age / 0.1, 1) * 0.025, y: Y, z: Z }, true);
        const incoming = marbles.find((m) => m.id === arriving);
        if (incoming && !nearStruck) {
          world.contactPair(balls[0].collider(0), incoming.body.collider(0), (m) => {
            for (let i = 0; i < m.numContacts(); i++) if (m.contactImpulse(i) > 0.0001) nearStruck = true;
          });
          if (nearStruck) {
            nearHits++;
            rt.audio.impulse(PICKUP, { preset: "clank", pitch: 1.9, gain: 0.35 });
          }
        }
        if (nearStruck) balls.forEach((b, i) => { pulse[i] ||= b.linvel().x < -0.0001; });
        const last = balls[4];
        const target = marbles.find((m) => m.id === waiting);
        let contact = false;
        if (target) world.contactPair(last.collider(0), target.body.collider(0), (m) => {
          for (let i = 0; i < m.numContacts(); i++) contact ||= m.contactImpulse(i) > 0.0001;
        });
        struck ||= contact;
        if (struck && nearStruck && pulse.every(Boolean) && age >= 0.14 && outletAge >= 0.05 + (outletLength + 0.012) / OUTLET_SPEED) {
          const incoming = marbles.find((m) => m.id === arriving);
          if (!incoming) return;
          const p = incoming.body.translation(), c = cup.translation();
          if (Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) > 0.035) return;
          destination = { x: WAITING.x - (p.x - c.x), y: Y - (p.y - c.y), z: Z - (p.z - c.z) };
          inputGrip = closeGrip(r, world, cup, incoming.body);
          farHits++;
          outletAge = 0;
          outletTarget = waiting;
          move(stop, { x: WAITING.x - 0.016, y: Y - 0.06, z: Z });
          phase = "transfer";
          age = 0;
        }
      } else if (phase === "transfer") {
        const a = { x: PICKUP.x - 0.025, y: Y, z: Z };
        const b = { ...a, z: Z + 0.085 };
        const c = { x: destination.x, y: destination.y, z: destination.z + 0.085 };
        const p = age < 0.18 ? lerp(a, b, age / 0.18) : age < 0.48 ? lerp(b, c, (age - 0.18) / 0.3) : lerp(c, destination, Math.min(1, (age - 0.48) / 0.18));
        cupAt(p, age < 0.05);
        if (age >= 0.69) move(seatBack, { x: WAITING.x + 0.016, y: Y, z: Z });
        if (age >= 0.72) {
          if (inputGrip?.isValid()) world.removeImpulseJoint(inputGrip, true);
          inputGrip = null;
          waiting = arriving;
          arriving = -1;
          relays++;
          phase = "return";
          age = 0;
          move(stop, { x: WAITING.x - 0.016, y: Y, z: Z });
        }
      } else {
        // Drop the empty cup below its new waiting marble, then return beneath the cradle.
        cupAt(age < 0.06 ? { ...destination, y: destination.y - age * 0.07 / 0.06 } : age < 0.18 ? lerp({ ...destination, y: destination.y - 0.07 }, { ...PICKUP, y: Y - 0.07 }, (age - 0.06) / 0.12) : { ...PICKUP, y: Y - 0.07 + Math.min(1, (age - 0.18) / 0.06) * 0.07 }, true);
        if (age >= 0.24) {
          cupAt(PICKUP, false);
          move(gate, { x: -1.83, y: Y - 0.06, z: Z });
          phase = "ready";
          age = 0;
        }
      }
    },
    sync() {
      for (const { body, mesh: m, offset } of moving) {
        const p = body.translation(), q = body.rotation();
        m.position.set(offset?.x ?? 0, offset?.y ?? 0, offset?.z ?? 0).applyQuaternion(q).add(new Vector3(p.x, p.y, p.z));
        m.quaternion.copy(q);
      }
      inputView.sync(cup, inputGrip, { x: 0, y: 0, z: 0 });
      outletView.sync(dog, outletGrip, { x: 0.022, y: 0, z: 0 });
      balls.forEach((body, i) => {
        const p = body.translation(); ballMeshes[i].position.set(p.x, p.y, p.z);
        const anchor = new Vector3(FIRST - i * 2 * R, Y + LENGTH, Z);
        const direction = new Vector3(p.x, p.y, p.z).sub(anchor);
        strings[i].position.copy(anchor).addScaledVector(direction, 0.5);
        strings[i].scale.set(1, direction.length(), 1);
        strings[i].quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction.normalize()));
      });
    },
    metrics: () => ({ relays, nearHits, farHits, waitingMarble: waiting, arrivingMarble: arriving, phase, maxSwing }),
  };
}
