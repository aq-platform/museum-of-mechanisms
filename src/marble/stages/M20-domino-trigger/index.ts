import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import type { Metrics } from "../../../core/registry";
import { MARBLE, SURFACE } from "../../constants";
import { stageLayout } from "../../layout";
import { addRail, railMesh } from "../../rail";
import type { StageContext, StageDefinition, StageInstance, Vec3Like } from "../../types";
import { Gate } from "./gate";
import {
  BED_START_Z,
  BED_Y,
  CURB,
  DOMINO,
  DOMINO_POSITIONS,
  ENTRY,
  ENTRY_GATE,
  HOLD_GATE,
  METER_GATE,
  GUARDS,
  RAILS,
  SLABS,
  TRACK_X,
} from "./plan";
import type { Slab } from "./plan";
import { DominoRow, FALLEN_TILT, STRUCK_TILT } from "./row";

const layout = stageLayout("M20");

/** A tick sounds when a domino leans this far. */
const CLACK_TILT = (25 * Math.PI) / 180;
/** The row stands up this long after the last domino fell, once it has stopped moving (s), and at the latest after MAX_SETTLE. */
const SETTLE = 0.15;
const MAX_SETTLE = 1.5;
/** The hold gate stays open at least this long (s). */
const OPEN_FOR = 0.4;
/** Speed below which the row counts as still (m/s). */
const STILL = 0.03;
/** A marble slower than this against a gate is waiting at it (m/s). */
const WAITING_SPEED = 0.15;
/** The hold gate stays open while a marble is within this distance before it (m). */
const HOLD_LEAD = 0.1;
/** A marble this far past the first domino has struck it, and the next may be let go (m). */
const STRUCK_BEHIND = 0.03;
/** A marble this far beyond a gate has been let go (m). */
const PASSED = 0.05;

/** The row: standing, being toppled, lying down (and settling), or being stood up again. */
type Phase = "ready" | "falling" | "settling" | "rising";

interface Marble {
  readonly p: Vec3Like;
  readonly speed: number;
}

/** The guard walls as one instanced mesh. */
function guardMesh(ctx: StageContext): InstancedMesh {
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), ctx.rt.materials.get("brass"), GUARDS.length);
  const matrix = new Matrix4();
  GUARDS.forEach((g, n) => {
    matrix.compose(
      new Vector3(g.centre.x, g.centre.y, g.centre.z),
      new Quaternion(g.rotation.x, g.rotation.y, g.rotation.z, g.rotation.w),
      new Vector3(2 * g.half.x, 2 * g.half.y, 2 * g.half.z),
    );
    mesh.setMatrixAt(n, matrix);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

const slabMesh = (ctx: StageContext, slab: Slab): void => {
  const mesh = new Mesh(new BoxGeometry(2 * slab.half.x, 2 * slab.half.y, 2 * slab.half.z), ctx.rt.materials.get("wood"));
  mesh.position.set(slab.centre.x, slab.centre.y, slab.centre.z);
  mesh.rotation.y = slab.yaw;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  ctx.root.add(mesh);
};

function create(ctx: StageContext): StageInstance {
  const { rapier, rt } = ctx;
  const row = new DominoRow(rt.materials);
  const entry = new Gate(ENTRY_GATE, rt.materials);
  const hold = new Gate(HOLD_GATE, rt.materials);
  const meter = new Gate(METER_GATE, rt.materials);
  const gates = [entry, hold, meter];
  let phase: Phase = "ready";
  /** Rows toppled to the end that no marble has yet been let through for. */
  let credits = 0;
  let since = 0;
  let openedAt = 0;
  let time = 0;
  const clacked: boolean[] = DOMINO_POSITIONS.map(() => false);

  for (const { path, bank } of RAILS) ctx.root.add(railMesh(path, rt.materials.get("steel"), { bank }));
  for (const slab of SLABS) slabMesh(ctx, slab);
  slabMesh(ctx, CURB);
  ctx.root.add(guardMesh(ctx));
  ctx.root.add(row.group, ...gates.map((g) => g.mesh));

  const marbleStates = (): Marble[] =>
    ctx.marbles().map(({ body }) => {
      const v = body.linvel();
      return { p: body.translation(), speed: Math.hypot(v.x, v.y, v.z) };
    });
  const setPhase = (next: Phase): void => {
    phase = next;
    since = time;
  };

  /** A marble at rest against `gate`. */
  const waitingAt = (gate: Gate, marbles: readonly Marble[]): boolean =>
    marbles.some(({ p, speed }) => {
      const along = gate.distanceAlong(p);
      return along > -(MARBLE.radius + 0.03) && along < 0 && Math.abs(gate.distanceAside(p)) < 0.02 && Math.abs(p.y - gate.plan.at.y) < 0.05 && speed < WAITING_SPEED;
    });
  /** A marble that has gone by `gate`. */
  const passedBy = (gate: Gate, marbles: readonly Marble[]): boolean =>
    marbles.some(({ p }) => gate.distanceAlong(p) > PASSED && gate.distanceAlong(p) < 0.5 && Math.abs(gate.distanceAside(p)) < 0.05 && Math.abs(p.y - gate.plan.at.y) < 0.05);
  /** A marble within `lead` before `gate`, or over it. */
  const near = (gate: Gate, marbles: readonly Marble[], lead: number): boolean =>
    marbles.some(({ p }) => {
      const along = gate.distanceAlong(p);
      return along > -lead && along < MARBLE.radius + 0.02 && Math.abs(gate.distanceAside(p)) < 0.03 && Math.abs(p.y - gate.plan.at.y) < 0.05;
    });
  /** Marbles on the run between the bed and the hold gate, or at the gate. */
  const onApproach = (p: Vec3Like): boolean =>
    Math.abs(p.x - TRACK_X) < 0.03 && p.z < BED_START_Z + MARBLE.radius && p.z > HOLD_GATE.at.z - 0.03 && p.y > HOLD_GATE.at.y - 0.03 && p.y < BED_Y + 0.05;
  /** A marble on its way from the entry gate to the end of the bed: the row must not be struck again, and nobody else may start, before it gets there. */
  const enRoute = (marbles: readonly Marble[]): boolean =>
    marbles.some(
      ({ p }) =>
        p.x > ENTRY_GATE.at.x + PASSED && p.x < TRACK_X + 0.03 && p.z > DOMINO.z - STRUCK_BEHIND && p.z < ENTRY.z + 0.02 && p.y > BED_Y - 0.1 && p.y < ENTRY.y + 0.05,
    );
  /** No marble on the run to the hold gate is still moving: a pack of marbles has come to rest against the gate and each other. */
  const settled = (marbles: readonly Marble[]): boolean => !marbles.some(({ p, speed }) => onApproach(p) && speed > WAITING_SPEED);

  return {
    build(world: RAPIER.World) {
      for (const { path, bank } of RAILS) addRail(rapier, world, path, { bank });
      const fixed = world.createRigidBody(rapier.RigidBodyDesc.fixed());
      for (const slab of [...SLABS, CURB]) {
        const half = slab.yaw / 2;
        world.createCollider(
          rapier.ColliderDesc.cuboid(slab.half.x, slab.half.y, slab.half.z)
            .setTranslation(slab.centre.x, slab.centre.y, slab.centre.z)
            .setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) })
            .setFriction(SURFACE.friction)
            .setRestitution(SURFACE.restitution),
          fixed,
        );
      }
      for (const g of GUARDS) {
        world.createCollider(
          rapier.ColliderDesc.cuboid(g.half.x, g.half.y, g.half.z)
            .setTranslation(g.centre.x, g.centre.y, g.centre.z)
            .setRotation(g.rotation)
            .setFriction(SURFACE.friction)
            .setRestitution(SURFACE.restitution),
          fixed,
        );
      }
      row.build(rapier, world);
      for (const gate of gates) gate.build(rapier, world);
    },
    reset() {
      row.reset();
      for (const gate of gates) gate.reset();
      phase = "ready";
      credits = 0;
      since = 0;
      openedAt = 0;
      time = 0;
      clacked.fill(false);
    },
    step(dt) {
      time += dt;
      const bodies = marbleStates();
      const marbles = bodies.map((m) => m.p);
      const last = row.count - 1;

      // The domino sounds: one tick as each leans over.
      for (let k = 0; k < row.count; k++) {
        if (!clacked[k] && row.tilt(k) > CLACK_TILT) {
          clacked[k] = true;
          rt.audio.impulse(DOMINO_POSITIONS[k] as Vec3Like, { preset: "tick", pitch: 0.9 + 0.025 * k, gain: 0.5 });
        }
      }

      switch (phase) {
        case "ready":
          if (row.tilt(0) > STRUCK_TILT) setPhase("falling");
          break;
        case "falling":
          if (row.tilt(last) > FALLEN_TILT) {
            credits++;
            setPhase("settling");
          }
          break;
        case "settling":
          if ((time - since > SETTLE && row.fastest() < STILL) || time - since > MAX_SETTLE) {
            row.startRising();
            setPhase("rising");
          }
          break;
        case "rising":
          if (row.rise(dt)) {
            clacked.fill(false);
            setPhase("ready");
          }
          break;
      }

      // The entry gate stops every marble, so each starts the run from rest. It lets the next one go as soon as the last has passed the
      // first domino, because the marble takes longer to get there than the row takes to fall and stand up again.
      if (entry.isClosed && waitingAt(entry, bodies) && !enRoute(bodies)) entry.open();
      else if (entry.wantsOpen && passedBy(entry, bodies) && !entry.blocked(marbles)) entry.close();

      // The hold gate keeps the marble until the last domino has fallen and the marble has come to rest against it; it closes again
      // once the marble has gone by.
      if (credits > 0 && hold.isClosed && !hold.wantsOpen && waitingAt(hold, bodies) && settled(bodies)) {
        credits--;
        hold.open();
        openedAt = time;
        rt.audio.impulse(HOLD_GATE.at, { preset: "clank", pitch: 1.2, gain: 0.7 });
      } else if (hold.isOpen && time - openedAt > OPEN_FOR && passedBy(hold, bodies) && !near(hold, bodies, HOLD_LEAD)) hold.close();

      // The meter gate stops the marble once more, so it reaches the exit port from rest after a short fall.
      if (meter.isClosed && waitingAt(meter, bodies)) meter.open();
      else if (meter.wantsOpen && passedBy(meter, bodies) && !meter.blocked(marbles)) meter.close();

      for (const gate of gates) gate.step(dt);
    },
    sync() {
      row.sync();
    },
    metrics(): Metrics {
      return {
        phase,
        dominoesDown: row.leaning(FALLEN_TILT),
        entryGateOpen: entry.openness,
        holdGateOpen: hold.openness,
        meterGateOpen: meter.openness,
        dominoes: DOMINO.count,
      };
    },
  };
}

export const stage: StageDefinition = {
  id: "M20",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: -1.6, y: 3.5, z: 0.2 }, yaw: 0.8 },
  sound: { pass: { preset: "clank", pitch: 1.3, gain: 0.6 } },
  create,
};
