import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  TorusGeometry,
  Vector3,
} from "three";
import type { Vec3Like } from "../../../audio/types";
import type { Metrics } from "../../../core/registry";
import { MARBLE_MASS, SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { RAIL, addRail, railMesh } from "../../rail";
import type { Rapier, StageContext, StageDefinition, StageInstance } from "../../types";
import { RaceController } from "./controller";
import { BRAKE_TUBE, GUARD, LANE_X, PLATE, TRAY_EDGE, buildTrack } from "./track";
import type { Lane, Stop } from "./track";

const layout = stageLayout("M26");

/** How far a stop plate lifts when its gate opens (m). */
const PIN_LIFT = 0.04;
/** How fast the switch tongue swings (rad/s). */
const TONGUE_RATE = 2.5;
/** Height of the base board's top face, and the pennants' travel on their masts (m). */
const BASE_TOP = 4.37;
const PENNANT = { low: 0.1, high: 0.3, speed: 0.6 } as const;
const FORWARD = new Vector3(0, 0, 1);

const sub = (a: Vec3Like, b: Vec3Like): Vector3 => new Vector3(a.x - b.x, a.y - b.y, a.z - b.z);

/** Distance from point (px, py, pz) to the segment from a to b. */
function segmentDistance(px: number, py: number, pz: number, a: Vec3Like, b: Vec3Like): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const lengthSq = dx * dx + dy * dy + dz * dz;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((px - a.x) * dx + (py - a.y) * dy + (pz - a.z) * dz) / lengthSq));
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy), pz - (a.z + t * dz));
}

/**
 * Polishes colliders so that a marble slides on them without friction: the pair's friction is the smaller of the two.
 * A steel ball that rolls on rods with friction hops at every joint of a polyline above about a metre per second, and
 * the cycloid and the ramp are polylines. The runs of this stage are polished, so a marble slides down them like the
 * point mass of the brachistochrone problem.
 */
function polish(rapier: Rapier, colliders: readonly RAPIER.Collider[], restitution?: number): void {
  for (const collider of colliders) {
    collider.setFriction(0);
    collider.setFrictionCombineRule(rapier.CoefficientCombineRule.Min);
    if (restitution !== undefined) {
      collider.setRestitution(restitution);
      collider.setRestitutionCombineRule(rapier.CoefficientCombineRule.Min);
    }
  }
}

const UP = new Vector3(0, 1, 0);

const collidersOf = (body: RAPIER.RigidBody): RAPIER.Collider[] => Array.from({ length: body.numColliders() }, (_, i) => body.collider(i));

export const stage: StageDefinition = {
  id: "M26",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  ...(layout.holdZones === undefined ? {} : { holdZones: layout.holdZones }),
  plate: {
    position: { x: 4.5 * Math.cos(layout.view.yaw), y: layout.view.height, z: 4.5 * Math.sin(layout.view.yaw) },
    yaw: Math.PI / 2 - layout.view.yaw,
  },
  sound: { pass: { preset: "chime", pitch: 1.5, gain: 0.6 } },

  create(ctx: StageContext): StageInstance {
    const track = buildTrack();
    const { materials } = ctx.rt;
    const lanes: readonly Lane[] = ["cycloid", "straight"];
    const rails = [track.feed, track.branchCycloid, track.branchStraight, track.laneCycloid, track.laneStraight, track.runOut];

    // Scenery: rails, brake coils, guard rods, struts, base board, tray, stop plates and pennants.
    for (const path of rails) ctx.root.add(railMesh(path, materials.get("steel")));
    const tongueGroup = new Group();
    tongueGroup.position.set(track.pivot.x, track.pivot.y, track.pivot.z);
    tongueGroup.add(railMesh(track.tongue, materials.get("steel")));
    ctx.root.add(tongueGroup);

    // Brake coils: brass rings round the braked rails, where the eddy-current brake works.
    const coilSpacing = 0.12;
    const coils: Matrix4[] = [];
    const brakeSegments = track.brakes.map((brake) => {
      const xs = brake.path.map((p) => p.x);
      const ys = brake.path.map((p) => p.y);
      const zs = brake.path.map((p) => p.z);
      const box = {
        min: { x: Math.min(...xs) - BRAKE_TUBE, y: Math.min(...ys) - BRAKE_TUBE, z: Math.min(...zs) - BRAKE_TUBE },
        max: { x: Math.max(...xs) + BRAKE_TUBE, y: Math.max(...ys) + BRAKE_TUBE, z: Math.max(...zs) + BRAKE_TUBE },
      };
      return { brake, box, segments: [] as [Vec3Like, Vec3Like][] };
    });
    for (const { brake, segments } of brakeSegments) {
      let next = coilSpacing / 2;
      let walked = 0;
      for (let i = 0; i + 1 < brake.path.length; i++) {
        const a = brake.path[i] as Vec3Like;
        const b = brake.path[i + 1] as Vec3Like;
        segments.push([a, b]);
        const d = sub(b, a);
        const length = d.length();
        d.normalize();
        const q = new Quaternion().setFromUnitVectors(FORWARD, d);
        for (; next <= walked + length; next += coilSpacing) {
          const c = new Vector3(a.x, a.y, a.z).addScaledVector(d, next - walked);
          coils.push(new Matrix4().compose(c, q, new Vector3(1, 1, 1)));
        }
        walked += length;
      }
    }
    const coilMesh = new InstancedMesh(new TorusGeometry(0.026, 0.004, 6, 16), materials.get("brass"), coils.length);
    coils.forEach((m, i) => {
      coilMesh.setMatrixAt(i, m);
    });
    coilMesh.castShadow = true;
    coilMesh.instanceMatrix.needsUpdate = true;
    ctx.root.add(coilMesh);

    const guardMatrices: Matrix4[] = track.guards.map(({ from, to }) => {
      const d = sub(to, from);
      const length = d.length();
      d.divideScalar(length);
      const mid = new Vector3((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
      return new Matrix4().compose(mid, new Quaternion().setFromUnitVectors(UP, d), new Vector3(1, length, 1));
    });
    const guardMesh = new InstancedMesh(new CylinderGeometry(GUARD.radius, GUARD.radius, 1, 6), materials.get("steel"), guardMatrices.length);
    guardMatrices.forEach((m, k) => {
      guardMesh.setMatrixAt(k, m);
    });
    guardMesh.castShadow = true;
    guardMesh.instanceMatrix.needsUpdate = true;
    ctx.root.add(guardMesh);

    const struts: Matrix4[] = [];
    for (const path of rails) {
      let next = 0;
      let run = 0;
      path.forEach((p, i) => {
        const q = path[i - 1];
        if (q !== undefined) run += Math.hypot(p.x - q.x, p.z - q.z);
        if (run >= next && p.y - RAIL.gauge > BASE_TOP + 0.03) {
          const height = p.y - RAIL.gauge - BASE_TOP;
          struts.push(new Matrix4().compose(new Vector3(p.x, BASE_TOP + height / 2, p.z), new Quaternion(), new Vector3(1, height, 1)));
          next = run + 0.45;
        }
      });
    }
    const strutMesh = new InstancedMesh(new CylinderGeometry(0.004, 0.004, 1, 6), materials.get("brass"), struts.length);
    struts.forEach((m, i) => {
      strutMesh.setMatrixAt(i, m);
    });
    strutMesh.castShadow = true;
    strutMesh.instanceMatrix.needsUpdate = true;
    ctx.root.add(strutMesh);

    const base = materials.mesh(new BoxGeometry(1.8, 0.04, 1.8), "wood");
    base.position.set(2.45, BASE_TOP - 0.02, -2.45);
    base.castShadow = true;
    base.receiveShadow = true;
    ctx.root.add(base);

    // The tray where both lanes end, and the funnel of its walls that gathers them into the run-out.
    const { tray } = track;
    const trayMesh = materials.mesh(new BoxGeometry(tray.right - tray.left, 0.006, tray.to - tray.from), "brass");
    trayMesh.position.set((tray.left + tray.right) / 2, tray.y - 0.003, (tray.from + tray.to) / 2);
    trayMesh.castShadow = true;
    trayMesh.receiveShadow = true;
    ctx.root.add(trayMesh);

    // The stop plates: a brass plate in front of each pocket and one across the feed, which lift clear when they let marbles go.
    const stops: { stop: Stop; held: () => boolean; mesh: Mesh; lift: Vector3; tilt: Quaternion }[] = [
      { stop: track.pockets.cycloid, held: () => !controller.pinsDown },
      { stop: track.pockets.straight, held: () => !controller.pinsDown },
      { stop: track.gate, held: () => !controller.gateOpen },
    ].map(({ stop, held }) => {
      const mesh = materials.mesh(new BoxGeometry(2 * PLATE.half, 2 * PLATE.height, 2 * PLATE.thickness), "brass");
      const tilt = new Quaternion().setFromUnitVectors(FORWARD, new Vector3(stop.down.x, stop.down.y, stop.down.z));
      mesh.quaternion.copy(tilt);
      mesh.castShadow = true;
      mesh.position.set(stop.pin.x, stop.pin.y, stop.pin.z);
      ctx.root.add(mesh);
      return { stop, held, mesh, tilt, lift: new Vector3(stop.up.x, stop.up.y, stop.up.z).multiplyScalar(PIN_LIFT) };
    });

    // The finish gantry with a pennant on a mast beside each lane. The winner's pennant climbs its mast.
    const mastX: Record<Lane, number> = { cycloid: LANE_X.cycloid - 0.07, straight: LANE_X.straight + 0.07 };
    const pennants = new Map<Lane, Mesh>();
    for (const lane of lanes) {
      const mast = materials.mesh(new CylinderGeometry(0.006, 0.006, 0.4, 8), "brass");
      mast.position.set(mastX[lane], track.finishY + 0.2, track.finishZ);
      mast.castShadow = true;
      ctx.root.add(mast);
      const flag = materials.mesh(new BoxGeometry(0.05, 0.035, 0.004), "brass");
      flag.name = `${lane} winner pennant`;
      flag.castShadow = true;
      flag.position.set(mastX[lane] + (lane === "cycloid" ? 0.03 : -0.03), track.finishY + PENNANT.low, track.finishZ);
      ctx.root.add(flag);
      pennants.set(lane, flag);
    }
    const pennantHeight: Record<Lane, number> = { cycloid: PENNANT.low, straight: PENNANT.low };

    // Physics state, replaced on every build.
    let tongueBody: RAPIER.RigidBody | null = null;
    let plateBodies: RAPIER.RigidBody[] = [];
    let yaw: number = track.tongueYaw.cycloid;

    const controller = new RaceController(
      track,
      () => {
        ctx.rt.audio.impulse(track.pockets.cycloid.rest, { preset: "clank", pitch: 1.2, gain: 0.7 });
      },
      (lane) => {
        const flag = pennants.get(lane) as Mesh;
        ctx.rt.audio.impulse(flag.position, { preset: "bell", pitch: lane === "cycloid" ? 1.5 : 1, gain: 0.8 });
      },
    );

    const quaternionOf = (angle: number): { x: number; y: number; z: number; w: number } => ({
      x: 0,
      y: Math.sin(angle / 2),
      z: 0,
      w: Math.cos(angle / 2),
    });

    /** The eddy-current brake: a marble on a braked rail stops turning and is slowed to that rail's speed, never sped up. */
    const brake = (dt: number): void => {
      for (const { body } of ctx.marbles()) {
        const t = body.translation();
        const zone = brakeSegments.find(
          ({ brake: b, segments, box }) =>
            (!b.whileHeld || !controller.pinsDown) &&
            t.x > box.min.x && t.x < box.max.x && t.y > box.min.y && t.y < box.max.y && t.z > box.min.z && t.z < box.max.z &&
            segments.some(([x, y]) => segmentDistance(t.x, t.y, t.z, x, y) < BRAKE_TUBE),
        );
        if (zone === undefined) continue;
        // Eddy currents damp spin as well as speed, so a marble leaves the brake sliding, not turning.
        body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        const v = body.linvel();
        const speed = Math.hypot(v.x, v.y, v.z);
        const excess = speed - zone.brake.speed;
        if (excess <= 0) continue;
        const k = (-Math.min(excess, zone.brake.rate * excess * dt) * MARBLE_MASS) / speed;
        body.applyImpulse({ x: v.x * k, y: v.y * k, z: v.z * k }, true);
      }
    };

    return {
      build(world) {
        for (const path of rails) polish(ctx.rapier, collidersOf(addRail(ctx.rapier, world, path)));
        const { tray } = track;
        const edge = TRAY_EDGE;
        const floor = world.createCollider(
          ctx.rapier.ColliderDesc.roundCuboid((tray.right - tray.left) / 2 - edge, 0.002, (tray.to - tray.from) / 2 - edge, edge)
            .setTranslation((tray.left + tray.right) / 2, tray.y - 0.002 - edge, (tray.from + tray.to) / 2)
            .setRestitution(SURFACE.restitution),
        );
        polish(ctx.rapier, [floor]);
        const guards = world.createRigidBody(ctx.rapier.RigidBodyDesc.fixed());
        for (const { from, to } of track.guards) {
          const d = sub(to, from);
          const length = d.length();
          d.divideScalar(length);
          const q = new Quaternion().setFromUnitVectors(UP, d);
          const guard = world.createCollider(
            ctx.rapier.ColliderDesc.capsule(length / 2, GUARD.radius)
              .setTranslation((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2)
              .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }),
            guards,
          );
          polish(ctx.rapier, [guard], 0);
        }
        tongueBody = world.createRigidBody(
          ctx.rapier.RigidBodyDesc.kinematicPositionBased()
            .setTranslation(track.pivot.x, track.pivot.y, track.pivot.z)
            .setRotation(quaternionOf(yaw)),
        );
        addRail(ctx.rapier, world, track.tongue, {}, tongueBody);
        polish(ctx.rapier, collidersOf(tongueBody));
        plateBodies = stops.map(({ stop, tilt }) => {
          const { pin } = stop;
          const body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(pin.x, pin.y, pin.z));
          const plate = world.createCollider(
            ctx.rapier.ColliderDesc.cuboid(PLATE.half, PLATE.height, PLATE.thickness)
              .setRotation({ x: tilt.x, y: tilt.y, z: tilt.z, w: tilt.w })
              .setRestitution(SURFACE.restitution),
            body,
          );
          polish(ctx.rapier, [plate]);
          return body;
        });
      },

      reset() {
        controller.reset();
        yaw = track.tongueYaw.cycloid;
        pennantHeight.cycloid = PENNANT.low;
        pennantHeight.straight = PENNANT.low;
      },

      step(dt) {
        const marbles = ctx.marbles().map(({ id, body }) => {
          const p = body.translation();
          const v = body.linvel();
          return { id, position: { x: p.x, y: p.y, z: p.z }, speed: Math.hypot(v.x, v.y, v.z) };
        });
        brake(dt);
        controller.update(dt, marbles);
        // The tongue swings quickly but not instantly, so that a marble it carries is moved along with it, not thrown.
        const target = track.tongueYaw[controller.tongue];
        yaw += Math.max(-TONGUE_RATE * dt, Math.min(TONGUE_RATE * dt, target - yaw));
        tongueBody?.setNextKinematicRotation(quaternionOf(yaw));
        stops.forEach(({ stop, held, lift }, i) => {
          const { pin } = stop;
          const l = held() ? { x: 0, y: 0, z: 0 } : lift;
          plateBodies[i]?.setNextKinematicTranslation({ x: pin.x + l.x, y: pin.y + l.y, z: pin.z + l.z });
        });
        for (const lane of lanes) {
          const target = controller.winner === lane ? PENNANT.high : PENNANT.low;
          const h = pennantHeight[lane];
          pennantHeight[lane] = h + Math.max(-PENNANT.speed * dt, Math.min(PENNANT.speed * dt, target - h));
        }
      },

      sync() {
        tongueGroup.rotation.y = yaw;
        for (const { stop, held, mesh, lift } of stops) {
          const { pin } = stop;
          const l = held() ? { x: 0, y: 0, z: 0 } : lift;
          mesh.position.set(pin.x + l.x, pin.y + l.y, pin.z + l.z);
        }
        for (const lane of lanes) (pennants.get(lane) as Mesh).position.y = track.finishY + pennantHeight[lane];
      },

      metrics(): Metrics {
        return {
          pairsRaced: controller.pairsRaced,
          cycloidWins: controller.wonBy.cycloid,
          straightWins: controller.wonBy.straight,
          cycloidTime: controller.times.cycloid,
          straightTime: controller.times.straight,
          winner: controller.winner ?? "none",
          pinsDown: controller.pinsDown,
          tongue: controller.tongue,
        };
      },
    };
  },
};
