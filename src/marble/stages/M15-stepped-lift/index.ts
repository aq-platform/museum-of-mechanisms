import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Mesh } from "three";
import { MARBLE, SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition, Vec3Like } from "../../types";

const plan = stageLayout("M15");
const Z = -0.375;
const INLET_GATE_X = -2.6;
const INLET_CLEAR_SECONDS = 0.35;
// Four 260 mm strokes offset the 30 mm inlet and 10 mm outlet drops: net rise = 1 m.
const RISE = 0.26;
const SETTLE = 0.12;
const LIFT_SECONDS = 0.45;
const OPEN = 0.65;
const PUSH = 0.75;
const PUSH_SECONDS = 0.23;
const RETURN = 1.02;
const CYCLE = RETURN + LIFT_SECONDS;
const OUTLET_RETURN = 1.08;
const centers = [-2.66, -2.745, -2.83, -2.915];
const entryPath: Vec3Like[] = [
  plan.entry.position,
  { x: -2.625, y: 4.8, z: -0.08 },
  { x: -2.60, y: 4.795, z: -0.22 },
  { x: -2.55, y: 4.785, z: -0.31 },
  { x: -2.55, y: 4.78, z: -0.35 },
  { x: -2.58, y: 4.775, z: Z },
  { x: -2.62, y: 4.77, z: Z },
];
const exitPath: Vec3Like[] = [
  { x: -2.96, y: 5.81, z: Z },
  { x: -2.985, y: 5.8, z: Z },
  plan.exit.position,
];

/** Each plate lifts, opens its nose, and sweeps the ball onto the next resting plate. */
export const stage: StageDefinition = {
  id: "M15",
  entry: plan.entry,
  exit: plan.exit,
  volumes: plan.volumes,
  plate: { position: { x: -2.85, y: 5.5, z: -0.8 }, yaw: -Math.PI / 2 },
  sound: { pass: { preset: "clank", pitch: 1.55, gain: 0.45 } },
  create(ctx) {
    const { rapier, rt, root } = ctx;
    // Different permitted entry speeds can bring the next marble to the foot
    // before the first plate has returned. Hold it on the inlet rail until then.
    const inletGate = new Mesh(new BoxGeometry(0.006, 0.05, 0.07), rt.materials.get("steel"));
    inletGate.name = "M15 inlet gate";
    inletGate.position.set(INLET_GATE_X, 4.70, Z);
    inletGate.castShadow = true;
    root.add(inletGate);
    let inletBody: RAPIER.RigidBody;
    let inletStall = 0;
    let inletSweep = -1;
    root.add(railMesh(entryPath, rt.materials.get("steel")), railMesh(exitPath, rt.materials.get("steel")));
    const guardPaths = [entryPath, [{ x: -2.94, y: 5.81, z: Z }, ...exitPath]];
    const guards = guardPaths.flatMap((path, pathIndex) =>
      path.slice(1).flatMap((end, i) => {
        const start = path[i]!;
        const dx = end.x - start.x;
        const dz = end.z - start.z;
        const pathLength = Math.hypot(dx, dz);
        // Taper after the last plate, seating the outgoing marble on the two rods.
        const width = (x: number) => pathIndex === 0 ? 0.026
          : 0.018 + 0.008 * Math.min(1, Math.max(0, (x + 2.985) / 0.045));
        return [-1, 1].map((side) => {
          const ax = start.x - side * dz / pathLength * width(start.x);
          const az = start.z + side * dx / pathLength * width(start.x);
          const bx = end.x - side * dz / pathLength * width(end.x);
          const bz = end.z + side * dx / pathLength * width(end.x);
          const length = Math.hypot(bx - ax, bz - az);
          const at = {
            x: (ax + bx) / 2,
            y: (start.y + end.y) / 2 + 0.005,
            z: (az + bz) / 2,
          };
          const mesh = new Mesh(new BoxGeometry(length + 0.008, 0.05, 0.006), rt.materials.get("steel"));
          mesh.position.set(at.x, at.y, at.z);
          mesh.rotation.y = -Math.atan2(bz - az, bx - ax);
          mesh.castShadow = true;
          root.add(mesh);
          return { mesh, at, length };
        });
      }),
    );
    const plates = centers.map((x, i) => {
      const y = 4.77 + i * RISE;
      const tray = new Mesh(new BoxGeometry(0.085, 0.012, 0.07), rt.materials.get("brass"));
      const gate = new Mesh(new BoxGeometry(0.006, 0.05, 0.07), rt.materials.get("steel"));
      const pusher = new Mesh(new BoxGeometry(0.006, 0.04, 0.06), rt.materials.get("brass"));
      for (const mesh of [tray, gate, pusher]) {
        mesh.castShadow = true;
        root.add(mesh);
      }
      const guides = [-1, 1].map((side) => {
        const mesh = new Mesh(new BoxGeometry(0.085, 0.04, 0.006), rt.materials.get("steel"));
        mesh.castShadow = true;
        root.add(mesh);
        return { mesh, side };
      });
      return { x, y, tray, gate, pusher, guides, elapsed: -1, bodies: [] as RAPIER.RigidBody[] };
    });
    const pose = (p: typeof plates[number]): Vec3Like[] => {
      const t = p.elapsed;
      const outlet = p.x === centers[3];
      const returnAt = outlet ? OUTLET_RETURN : RETURN;
      const stroke = (time: number) => {
        const u = Math.min(1, Math.max(0, time / LIFT_SECONDS));
        // The final plate decelerates below gravity, keeping the ball seated at the outlet.
        return outlet ? u * u * (3 - 2 * u) : u;
      };
      // An arrival trips the plate's motor. Only kinematic machine bodies are driven;
      // the marble is supported and transferred by their contact forces.
      let lift = 0;
      if (t >= 0 && t < OPEN) lift = RISE * stroke(t - SETTLE);
      else if (t >= OPEN && t < returnAt) lift = RISE;
      else if (t >= returnAt) lift = RISE * (1 - stroke(t - returnAt));
      const sweep = t < 0 ? 0 : Math.min(1, Math.max(0, (t - PUSH) / (outlet ? 0.28 : PUSH_SECONDS)));
      const deployed = t >= OPEN && t < returnAt;
      const surface = p.y - MARBLE.radius + lift;
      const pusherX = p.x + (outlet ? 0.065 : 0.04) - (outlet ? 0.14 : 0.11) * sweep;
      // Raise the final backstop behind the arrival before it can rebound under it.
      // Its longer sweep keeps contact until the marble crosses onto the next rail.
      const pusherHeight = outlet ? (t >= 0 ? MARBLE.radius : -0.05) : (deployed ? 0.02 : -0.05);
      return [
        { x: p.x, y: surface - 0.006, z: Z },
        { x: p.x - 0.0425, y: surface + 0.025 - (deployed ? 0.065 : 0), z: Z },
        { x: pusherX, y: surface + pusherHeight, z: Z },
        ...p.guides.map(({ side }) => ({ x: p.x, y: surface + 0.02, z: Z + side * 0.038 })),
      ];
    };
    const sync = (): void => {
      if (inletBody) inletGate.position.copy(inletBody.translation());
      for (const p of plates) {
        [p.tray, p.gate, p.pusher, ...p.guides.map((g) => g.mesh)].forEach((mesh, i) => {
          const body = p.bodies[i];
          const at = body?.translation() ?? pose(p)[i]!;
          mesh.position.set(at.x, at.y, at.z);
        });
      }
    };
    sync();
    return {
      build(world) {
        inletBody = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(INLET_GATE_X, 4.70, Z));
        world.createCollider(rapier.ColliderDesc.cuboid(0.003, 0.025, 0.035)
          .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), inletBody);
        addRail(rapier, world, entryPath);
        addRail(rapier, world, exitPath);
        for (const g of guards) {
          world.createCollider(rapier.ColliderDesc.cuboid((g.length + 0.008) / 2, 0.025, 0.003)
            .setTranslation(g.at.x, g.at.y, g.at.z).setRotation(g.mesh.quaternion)
            .setFriction(SURFACE.friction).setRestitution(SURFACE.restitution));
        }
        for (const p of plates) {
          const sizes: [number, number, number][] = [
            [0.0425, 0.006, 0.035], // tray
            [0.003, 0.025, 0.035], // gate
            [0.003, 0.02, 0.03], // pusher
            [0.0425, 0.02, 0.003], [0.0425, 0.02, 0.003], // side guides
          ];
          p.bodies = pose(p).map((at, i) => {
            const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y, at.z));
            const size = sizes[i]!;
            world.createCollider(rapier.ColliderDesc.cuboid(...size).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), body);
            return body;
          });
        }
      },
      reset() {
        for (const p of plates) p.elapsed = -1;
        inletStall = 0;
        inletSweep = -1;
      },
      step(dt) {
        for (const p of plates) {
          if (p.elapsed < 0 && ctx.marbles().some(({ body }) => {
            const at = body.translation();
            return Math.abs(at.x - p.x) < 0.033 && Math.abs(at.z - Z) < 0.025 && Math.abs(at.y - p.y) < 0.025;
          })) {
            p.elapsed = 0;
            rt.audio.impulse({ x: p.x, y: p.y, z: Z }, { preset: "tick", pitch: 0.8 + centers.indexOf(p.x) * 0.12, gain: 0.18 });
          }
          if (p.elapsed >= 0) {
            p.elapsed += dt;
            if (p.elapsed > (p.x === centers[3] ? OUTLET_RETURN + LIFT_SECONDS : CYCLE)) p.elapsed = -1;
          }
          pose(p).forEach((at, i) => p.bodies[i]!.setNextKinematicTranslation(at));
        }
        const ready = plates[0]!.elapsed < 0;
        if (inletSweep < 0) {
          // A queued marble can settle between the rod ends at the inlet bend.
          // Once the first plate is ready, the gate slides behind that stalled
          // marble and sweeps it onto the plate through physical contact.
          const stalled = ready && ctx.marbles().some(({ body }) => {
            const at = body.translation();
            const v = body.linvel();
            return Math.abs(at.x + 2.58) < 0.012 && Math.abs(at.y - 4.775) < 0.015
              && Math.abs(at.z - Z) < 0.02 && Math.hypot(v.x, v.y, v.z) < 0.02;
          });
          inletStall = stalled ? inletStall + dt : 0;
          if (inletStall >= 0.2) { inletSweep = 0; inletStall = 0; }
        }
        if (inletSweep >= 0) {
          inletSweep = Math.min(INLET_CLEAR_SECONDS, inletSweep + dt);
          const t = inletSweep / INLET_CLEAR_SECONDS;
          inletBody.setNextKinematicTranslation({ x: -2.55 - 0.065 * t, y: 4.79, z: Z });
          if (t === 1) inletSweep = -1;
        } else {
          inletBody.setNextKinematicTranslation({ x: INLET_GATE_X, y: ready ? 4.70 : 4.79, z: Z });
        }
      },
      sync,
      metrics: () => ({ rise: plan.exit.position.y - plan.entry.position.y, activePlates: plates.filter((p) => p.elapsed >= 0).length }),
    };
  },
};
