import type { RigidBody, Collider } from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Group, Quaternion, Euler } from "three";
import { SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition, Vec3Like } from "../../types";

const layout = stageLayout("M03");
const home = { ...layout.entry.position, z: layout.entry.position.z + 0.24 };
const dock = { ...layout.exit.position, z: layout.exit.position.z + 0.14 };
const inlet = [layout.entry.position, { ...home, z: 0.19 }];
const outlet = [{ ...dock, z: 0.22 }, layout.exit.position];
const bed = [{ x: 0, y: 0, z: -0.06 }, { x: 0, y: 0, z: 0.06 }];
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** M03; R01/R14 strings and plate, R07 sound, R16/R17 materials, R30 procedural geometry.
 * A gated tipping cradle: its walls, never a force applied to a marble, provide the drive. */
export const stage: StageDefinition = {
  id: "M03", entry: layout.entry, exit: layout.exit, volumes: layout.volumes,
  plate: { position: { x: 3.2, y: 10.15, z: 1.2 }, yaw: Math.PI / 4 },
  sound: { pass: { preset: "clank", pitch: 1.35, gain: 0.65 } },
  create(ctx) {
    const cradle = new Group();
    ctx.root.add(cradle);
    for (const path of [inlet, outlet]) ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
    cradle.add(railMesh(bed, ctx.rt.materials.get("steel")));
    const pieces = [
      { size: [0.04, 0.12, 0.16], at: [-0.037, 0.01, 0], material: "brass" },
      { size: [0.04, 0.12, 0.16], at: [0.037, 0.01, 0], material: "glass" },
      { size: [0.11, 0.12, 0.04], at: [0, 0.01, 0.055], material: "brass" },
      { size: [0.11, 0.12, 0.04], at: [0, 0.01, -0.055], material: "brass" },
    ] as const;
    const meshes = pieces.map((p) => {
      const mesh = ctx.rt.materials.mesh(new BoxGeometry(...p.size), p.material);
      mesh.position.set(p.at[0], p.at[1], p.at[2]);
      mesh.castShadow = true;
      cradle.add(mesh);
      return mesh;
    });
    for (const y of [-0.0185, 0.052]) {
      const panel = ctx.rt.materials.mesh(new BoxGeometry(0.11, 0.012, 0.16), y < 0 ? "steel" : "glass");
      panel.position.y = y;
      panel.castShadow = true;
      cradle.add(panel);
    }
    const base = ctx.rt.materials.mesh(new BoxGeometry(1.7, 0.04, 1.25), "wood");
    base.position.set(2.45, 9.43, 0.75);
    base.castShadow = true;
    base.receiveShadow = true;
    ctx.root.add(base);
    let body: RigidBody;
    let gates: Collider[] = [];
    let phase: "ready" | "settle" | "carry" | "release" | "return" = "ready";
    let elapsed = 0;
    let side = -1;
    let left = 0;
    let right = 0;
    let carried = -1;
    let returnZ = dock.z;
    const q = new Quaternion();
    const pose = (p: Vec3Like, yaw = 0, tip = 0): void => {
      q.setFromEuler(new Euler(0, yaw, tip));
      body.setNextKinematicTranslation(p);
      body.setNextKinematicRotation(q);
    };
    const gate = (index: number, open: boolean): void => {
      const p = pieces[index + 2]!;
      gates[index]!.setTranslationWrtParent({ x: p.at[0], y: p.at[1] - (open ? 0.18 : 0), z: p.at[2] });
      meshes[index + 2]!.position.y = p.at[1] - (open ? 0.18 : 0);
    };
    return {
      build(world) {
        addRail(ctx.rapier, world, inlet);
        addRail(ctx.rapier, world, outlet);
        body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(home.x, home.y, home.z));
        addRail(ctx.rapier, world, bed, {}, body);
        const colliders = pieces.map((p) => world.createCollider(ctx.rapier.ColliderDesc.cuboid(p.size[0] / 2, p.size[1] / 2, p.size[2] / 2)
          .setTranslation(p.at[0], p.at[1], p.at[2]).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body));
        for (const y of [-0.0185, 0.052]) world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.055, 0.006, 0.08)
          .setTranslation(0, y, 0).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
        gates = colliders.slice(2);
        gate(0, false);
        gate(1, true);
      },
      reset() { phase = "ready"; elapsed = 0; side = -1; left = 0; right = 0; carried = -1; returnZ = dock.z; },
      step(dt) {
        elapsed += dt;
        if (phase === "ready") {
          const marble = ctx.marbles().find(({ body: b }) => {
            const p = b.translation();
            return Math.abs(p.x - home.x) < 0.016 && Math.abs(p.y - home.y) < 0.025 && p.z > home.z && p.z < home.z + 0.05;
          });
          if (marble) { carried = marble.id; phase = "settle"; elapsed = 0; gate(1, false); }
        } else if (phase === "settle" && elapsed >= 0.2) {
          phase = "carry"; elapsed = 0;
          ctx.rt.audio.impulse(home, { preset: "clank", pitch: side < 0 ? 0.85 : 1.1, gain: 0.45 });
        } else if (phase === "carry") {
          const t = Math.min(elapsed / 1.52, 1);
          const s = smooth(t);
          // Both branches meet the same docks. The sideways bow and tilt reverse after each delivery.
          pose({ x: home.x + (dock.x - home.x) * s + side * 0.32 * Math.sin(Math.PI * s),
            y: home.y + (dock.y - home.y) * s,
            z: home.z + (dock.z - home.z) * s + 0.85 * Math.sin(Math.PI * s) }, Math.PI * s, side * 0.18 * Math.sin(Math.PI * s));
          if (t === 1) { phase = "release"; elapsed = 0; gate(0, true); if (side < 0) left++; else right++; }
        } else if (phase === "release") {
          pose({ ...dock, z: dock.z - 0.55 * elapsed }, Math.PI);
          const marble = ctx.marbles().find((m) => m.id === carried);
          if (!marble || marble.body.translation().z < -0.025) {
            // Return from the release pose; jumping ahead sweeps the walls
            // through the marble after it has crossed the exit port.
            returnZ = dock.z - 0.55 * elapsed;
            phase = "return"; elapsed = 0; side *= -1; gate(1, true);
          }
        } else if (phase === "return") {
          // Withdraw straight off the outgoing rail before swinging sideways.
          const withdraw = 0.15 * smooth(Math.min(elapsed / 0.1, 1));
          const s = smooth(Math.min(Math.max((elapsed - 0.1) / 0.7, 0), 1));
          pose({ x: dock.x + (home.x - dock.x) * s, y: dock.y + (home.y - dock.y) * s,
            z: returnZ + withdraw + (home.z - returnZ - 0.15) * s }, Math.PI * (1 - s));
          if (s === 1) { phase = "ready"; elapsed = 0; carried = -1; gate(0, false); }
        }
      },
      sync() { cradle.position.copy(body.translation()); cradle.quaternion.copy(body.rotation()); },
      metrics() { return { left, right, nextSide: side, carried }; },
    };
  },
};
