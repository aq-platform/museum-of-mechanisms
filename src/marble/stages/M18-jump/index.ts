import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Group, Quaternion, Vector3 } from "three";
import { SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition } from "../../types";

const layout = stageLayout("M18");
// A shallow uphill lip gives the ball a ballistic flight; no collider bridges the gap.
const inlet = Array.from({ length: 17 }, (_, i) => {
  const t = i / 16;
  return { x: -3.375, y: 4.5 - 0.63 * t * t + 0.46 * t * t * t, z: -0.45 * t };
});
const outlet = [{ x: -4.125, y: 4.02, z: -0.35 }, { x: -4.125, y: 4, z: -0.04 }, layout.exit.position];
// The ramp lip is at z = -0.45; the catcher floor starts at z = -0.75 (30 cm).
const home = { x: -3.375, y: 3.93, z: -0.90 };
const dock = { x: -4.125, y: 4.0325, z: -0.22 };
const cupParts = [
  { size: [0.24, 0.04, 0.30], at: [0, -0.0325, 0] },
  { size: [0.03, 0.18, 0.34], at: [-0.135, 0.07, 0] },
  { size: [0.03, 0.18, 0.34], at: [0.135, 0.07, 0] },
  { size: [0.30, 0.18, 0.03], at: [0, 0.07, -0.165] },
  { size: [0.30, 0.18, 0.03], at: [0, 0.07, 0.165] },
] as const;

export const stage: StageDefinition = {
  id: "M18", entry: layout.entry, exit: layout.exit, volumes: layout.volumes,
  plate: { position: { x: -4.45, y: 4.65, z: -0.4 }, yaw: -Math.PI / 2 },
  sound: { pass: { preset: "chime", pitch: 1.8, gain: 0.4 } },
  create(ctx) {
    const parts: { size: [number, number, number]; position: Vector3; rotation: Quaternion }[] = [];
    for (const path of [inlet, outlet]) {
      ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
      for (let i = 0; i + 1 < path.length; i++) {
        const a = new Vector3().copy(path[i]!);
        const b = new Vector3().copy(path[i + 1]!);
        const d = b.clone().sub(a);
        const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), d.clone().normalize());
        parts.push({ size: [path === outlet ? 0.28 : 0.16, 0.008, d.length() + 0.008],
          position: a.clone().add(b).multiplyScalar(0.5).add(new Vector3(0, -0.0165, 0)), rotation });
        for (const side of [-1, 1]) {
          const position = a.clone().add(b).multiplyScalar(0.5)
            .add(new Vector3(side * (path === outlet ? 0.144 : 0.084), 0.035, 0).applyQuaternion(rotation));
          parts.push({ size: [0.008, 0.1, d.length() + 0.008], position, rotation });
        }
      }
    }
    // Tapered glass cheeks align the shuttle's passenger with the standard exit rail.
    for (const side of [-1, 1]) {
      const a = new Vector3(-4.125 + side * 0.13, 4.05, -0.3);
      const b = new Vector3(-4.125 + side * 0.019, 4.05, 0);
      const direction = b.clone().sub(a);
      parts.push({ size: [0.008, 0.14, direction.length()], position: a.add(b).multiplyScalar(0.5),
        rotation: new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), direction.normalize()) });
    }
    for (const part of parts) {
      const mesh = ctx.rt.materials.mesh(new BoxGeometry(...part.size), part.size[1] === 0.008 ? "brass" : "glass");
      mesh.position.copy(part.position);
      mesh.quaternion.copy(part.rotation);
      mesh.castShadow = true;
      ctx.root.add(mesh);
    }
    const cup = new Group();
    for (const p of cupParts) {
      const mesh = ctx.rt.materials.mesh(new BoxGeometry(...p.size), p.at[1] < 0 ? "brass" : "glass");
      mesh.position.set(p.at[0], p.at[1], p.at[2]);
      mesh.castShadow = true;
      cup.add(mesh);
    }
    ctx.root.add(cup);
    cup.position.copy(home);
    const exitGate = ctx.rt.materials.mesh(new BoxGeometry(0.28, 0.10, 0.008), "brass");
    exitGate.position.set(dock.x, 4.045, -0.025);
    exitGate.castShadow = true;
    ctx.root.add(exitGate);
    let outletGate: RAPIER.RigidBody;
    let body: RAPIER.RigidBody;
    let gate: RAPIER.Collider;
    let phase: "ready" | "settle" | "carry" | "release" | "return" = "ready";
    let elapsed = 0;
    const pose = new Vector3().copy(home);
    return {
      build(world) {
        addRail(ctx.rapier, world, [layout.entry.position, { x: -3.375, y: 4.5, z: -0.025 }]);
        addRail(ctx.rapier, world, outlet);
        for (const p of parts) world.createCollider(ctx.rapier.ColliderDesc.cuboid(p.size[0] / 2, p.size[1] / 2, p.size[2] / 2)
          .setTranslation(p.position.x, p.position.y, p.position.z).setRotation(p.rotation)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
        outletGate = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(dock.x, 4.045, -0.025));
        world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.14, 0.05, 0.004)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), outletGate);
        body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(home.x, home.y, home.z));
        for (const p of cupParts) {
          const collider = world.createCollider(ctx.rapier.ColliderDesc.cuboid(p.size[0] / 2, p.size[1] / 2, p.size[2] / 2)
            .setTranslation(p.at[0], p.at[1], p.at[2]).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
          if (p.at[2] > 0.1) gate = collider;
        }
      },
      reset() { phase = "ready"; elapsed = 0; pose.copy(home); },
      step(dt) {
        elapsed += dt;
        if (phase === "ready" && ctx.marbles().some(({ body: marble }) => {
          const p = marble.translation();
          return Math.abs(p.x - home.x) < 0.07 && p.z < -0.76 && p.z > -0.94 && p.y < 4.09 && p.y > 3.88;
        })) { phase = "settle"; elapsed = 0; }
        if (phase === "settle" && elapsed >= 0.08) { phase = "carry"; elapsed = 0; }
        // Only the catcher is driven. Marble velocities and positions are never assigned here.
        if (phase === "carry") {
          const t = Math.min(1, elapsed / 0.5);
          const ease = t * t * (3 - 2 * t);
          pose.copy(home).lerp(dock, ease);
          if (t === 1) { phase = "release"; elapsed = 0; }
        } else if (phase === "release") {
          // The rear cheek pushes at port speed before the tray withdraws below the rail.
          pose.z = dock.z + 0.55 * elapsed;
          pose.y = dock.y - Math.max(0, elapsed - 0.72) * 3;
          if (elapsed >= 0.8) { phase = "return"; elapsed = 0; }
        } else if (phase === "return") {
          // Return below both the outgoing passenger and the next incoming flight.
          const t = Math.min(1, elapsed / 0.12);
          pose.set(dock.x + (home.x - dock.x) * t, home.y - 0.25 * Math.min(1, (1 - t) / 0.2),
            0.22 + (home.z - 0.22) * t);
          if (t === 1) { phase = "ready"; elapsed = 0; }
        }
        gate.setTranslationWrtParent({ x: 0, y: (phase !== "settle" && phase !== "carry") ? -0.2 : 0.07, z: 0.165 });
        // Keep the passenger behind the exit plane until the rear cheek can supply port speed.
        const open = (phase === "release" && elapsed >= 0.57) || phase === "return";
        outletGate.setNextKinematicTranslation({ x: dock.x, y: open ? 3.8 : 4.045, z: -0.025 });
        body.setNextKinematicTranslation(pose);
      },
      sync() {
        cup.position.copy(body?.translation() ?? home);
        if (outletGate !== undefined) exitGate.position.copy(outletGate.translation());
        cup.children[4]!.position.y = (phase !== "settle" && phase !== "carry") ? -0.2 : 0.07;
      },
    };
  },
};
