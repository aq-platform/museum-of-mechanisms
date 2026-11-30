import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import type { Material } from "three";
import { SURFACE } from "../../constants";
import { addRail, railMesh } from "../../rail";
import { stageLayout } from "../../layout";
import { Spring } from "../../../lib/parts";
import type { StageDefinition, StageInstance, Vec3Like } from "../../types";
import {
  ARM_LENGTH,
  AXIS,
  CUP,
  CUP_REST,
  D,
  ENTRY_RAIL,
  EXIT,
  EXIT_RAIL,
  FENCE_END_Z,
  GATE,
  GATE_REST_Z,
  NET,
  NORMAL,
  PIVOT,
  RADIAL,
  SWEEP,
  U,
  Y,
  armPoint,
  floorTop,
} from "./geometry";

const layout = stageLayout("M21");

/** Marble centre at which the cup counts as holding a marble: along the arm, across it, and above the cup floor (m). */
const CUP_ZONE = { inner: ARM_LENGTH - CUP.innerReach, outer: ARM_LENGTH + 0.02, across: CUP.halfWidth, below: -0.02, above: 0.03 } as const;
/** The marble must lie in the cup this long, slower than `TRIP_SPEED`, before its weight trips the catch (s, m/s). */
const TRIP_DWELL = 0.1;
const TRIP_SPEED = 0.5;
/**
 * The cup's speed at the stop (m/s), found by running the stage until the thrown marble lands in the middle of the net. The
 * spring's torque per unit inertia is then fixed: it is free at the stop, so the arm turns from rest and reaches `THROW_SPEED / ARM_LENGTH` there.
 */
const THROW_SPEED = 5;
const SPRING_RATE = (THROW_SPEED / ARM_LENGTH / SWEEP) ** 2;
/** After the throw the arm rests against its stop for this long, then a crank winds it back at this rate (s, rad/s). */
const HOLD_TIME = 0.35;
const WIND_RATE = 1.4;
/** The cup is solid again this long after the throw, when the marble is a metre away (s). */
const CUP_CLEAR = 0.15;
/** The gate opens for a marble that has lain against it, slower than `GATE_SPEED`, for `GATE_DWELL` seconds; it moves in `GATE_TRAVEL` seconds. */
const GATE_SPEED = 0.25;
const GATE_DWELL = 0.05;
/** ...and lies this close to the middle of the throat (m). */
const GATE_CENTRE = 0.012;
const GATE_TRAVEL = 0.08;
/** The gate shuts once no marble has been near it for this long (s). */
const GATE_CLEAR = 0.2;

const FENCE_GAP = 0.0165;
const FENCE_HALF_THICKNESS = 0.002;

interface Solid {
  readonly centre: Vector3;
  readonly half: Vector3;
  readonly rotation: Quaternion;
}

const solid = (centre: Vector3, half: Vector3, rotation = new Quaternion()): Solid => ({ centre, half, rotation });

function addSolid(rapier: StageInstanceRapier, world: RAPIER.World, body: RAPIER.RigidBody, s: Solid): RAPIER.Collider {
  const desc = rapier.ColliderDesc.cuboid(s.half.x, s.half.y, s.half.z)
    .setTranslation(s.centre.x, s.centre.y, s.centre.z)
    .setRotation({ x: s.rotation.x, y: s.rotation.y, z: s.rotation.z, w: s.rotation.w })
    .setFriction(SURFACE.friction)
    .setRestitution(SURFACE.restitution);
  return world.createCollider(desc, body);
}
type StageInstanceRapier = typeof RAPIER;

function boxMesh(s: Solid, material: Material): Mesh {
  const m = new Mesh(new BoxGeometry(s.half.x * 2, s.half.y * 2, s.half.z * 2), material);
  m.position.copy(s.centre);
  m.quaternion.copy(s.rotation);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A vertical wall along the segment (x0, z0) to (x1, z1), standing `NET.wallHeight` (or `height`) above the floor. */
function wall(x0: number, z0: number, x1: number, z1: number, height: number = NET.wallHeight): Solid {
  const length = Math.hypot(x1 - x0, z1 - z0);
  const bottom = Math.min(floorTop(z0), floorTop(z1)) - 0.02;
  const top = Math.max(floorTop(z0), floorTop(z1)) + height;
  const rotation = new Quaternion().setFromAxisAngle(Y, -Math.atan2(z1 - z0, x1 - x0));
  return solid(
    new Vector3((x0 + x1) / 2, (bottom + top) / 2, (z0 + z1) / 2),
    new Vector3(length / 2 + NET.thickness / 2, (top - bottom) / 2, NET.thickness / 2),
    rotation,
  );
}

/** The fixed parts of the net: tilted floor, three side walls and two funnel walls to the gate. */
function netSolids(): Solid[] {
  const zNorth = EXIT_RAIL[0]?.z ?? NET.gateZ;
  const zMid = (zNorth + NET.south) / 2;
  const length = NET.south - zNorth;
  const halfThick = 0.006;
  const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -NET.slope);
  const normal = new Vector3(0, 1, 0).applyQuaternion(tilt);
  const surface = new Vector3((NET.west + NET.east) / 2, floorTop(zMid), zMid);
  const floor = solid(
    surface.addScaledVector(normal, -halfThick),
    new Vector3((NET.east - NET.west) / 2 + NET.thickness, halfThick, length / 2 / Math.cos(NET.slope)),
    tilt,
  );
  const xT = EXIT.x;
  const net = 0.22;
  // Low guides keep a landing marble between the rods until it settles onto the exit rail.
  const fences = railFences(EXIT_RAIL.filter((p) => p.z >= FENCE_END_Z - 1e-9), FENCE_GAP);
  return [
    floor,
    wall(NET.west, NET.south, NET.west, NET.funnelStart),
    wall(NET.east, NET.south, NET.east, NET.funnelStart, net),
    wall(NET.west, NET.south, NET.east, NET.south),
    wall(NET.west, NET.funnelStart, xT - NET.throat, NET.gateZ),
    wall(NET.east, NET.funnelStart, xT + NET.throat, NET.gateZ),
    ...fences,
  ];
}

/** Open-topped rail guides catch lateral drift without changing a marble's position or velocity. */
function railFences(path: readonly Vec3Like[], gap: number): Solid[] {
  return path.slice(0, -1).flatMap((start, k) => {
    const end = path[k + 1]!;
    const along = new Vector3(end.x - start.x, end.y - start.y, end.z - start.z);
    const length = along.length();
    const tilt = new Quaternion().setFromUnitVectors(new Vector3(0, 0, -1), along.normalize());
    return [-1, 1].map((side) => solid(
      new Vector3(start.x + side * (gap + FENCE_HALF_THICKNESS), (start.y + end.y) / 2 + 0.005, (start.z + end.z) / 2),
      new Vector3(FENCE_HALF_THICKNESS, 0.018, length / 2),
      tilt,
    ));
  });
}

/** The pieces of the throwing arm, in the frame of its pivot with the arm cocked. */
function armSolids(): { cup: Solid[]; bar: Solid } {
  const basis = new Matrix4().makeBasis(RADIAL, NORMAL, U);
  const rotation = new Quaternion().setFromRotationMatrix(basis);
  const piece = (r: number, n: number, u: number, hr: number, hn: number, hu: number): Solid =>
    solid(armPoint(r, n, u), new Vector3(hr, hn, hu), rotation);
  const marbleR = 0.0125;
  const inner = ARM_LENGTH - CUP.innerReach;
  const outer = ARM_LENGTH + marbleR + CUP.wall;
  const rc = (inner + outer) / 2;
  const hr = (outer - inner) / 2;
  const floorN = -marbleR - CUP.floor;
  const wallN = -marbleR + CUP.wallHeight / 2;
  const side = CUP.halfWidth + CUP.wall;
  return {
    cup: [
      piece(rc, floorN, 0, hr, CUP.floor, side + CUP.wall),
      piece(outer - CUP.wall, wallN, 0, CUP.wall, CUP.wallHeight / 2, CUP.halfWidth),
      piece(inner + CUP.wall, wallN, 0, CUP.wall, CUP.wallHeight / 2, CUP.halfWidth),
      piece(rc, wallN, side, hr, CUP.wallHeight / 2, CUP.wall),
      piece(rc, wallN, -side, hr, CUP.wallHeight / 2, CUP.wall),
    ],
    bar: piece(inner / 2, floorN, 0, inner / 2, CUP.floor, 0.01),
  };
}

export const stage: StageDefinition = {
  id: "M21",
  entry: layout.entry,
  exit: layout.exit,
  volumes: layout.volumes,
  plate: { position: { x: -3.08, y: 3.45, z: -0.95 }, yaw: -Math.PI / 2 },
  sound: { pass: { preset: "clank", pitch: 1.5, gain: 0.7 } },
  create(ctx): StageInstance {
    const { rapier, rt } = ctx;
    const steel = rt.materials.get("steel");
    const brass = rt.materials.get("brass");
    const wood = rt.materials.get("wood");

    // M20 can hand over a rolling marble with sideways velocity. Keep it on the inlet until it drops into the cup.
    const fixed = [...netSolids(), ...railFences(ENTRY_RAIL, FENCE_GAP)];
    const arm = armSolids();
    const gateCentre = new Vector3(EXIT.x, NET.floorY + 0.005, NET.gateZ);
    const gateSolid = solid(new Vector3(), new Vector3(GATE.halfWidth, GATE.halfHeight, GATE.halfDepth));

    // Scenery and visible parts. The marble's own parts are drawn from the same solids that collide.
    ctx.root.add(railMesh(ENTRY_RAIL, steel), railMesh(EXIT_RAIL, steel));
    fixed.forEach((s, i) => ctx.root.add(boxMesh(s, i === 0 ? wood : brass)));
    const netCords = cordNet(steel);
    ctx.root.add(netCords);

    const armGroup = new Group();
    armGroup.position.copy(PIVOT);
    ctx.root.add(armGroup);
    for (const s of [...arm.cup, arm.bar]) armGroup.add(boxMesh(s, brass));
    const tail = new Mesh(new CylinderGeometry(0.006, 0.006, 1, 12), steel);
    const tailPoint = armPoint(-0.09, 0, 0);
    tail.position.copy(tailPoint.clone().addScaledVector(U, 0.0325));
    tail.castShadow = true;
    tail.scale.y = 0.065;
    tail.quaternion.setFromUnitVectors(Y, U);
    armGroup.add(tail);
    const counterweight = new Mesh(new BoxGeometry(0.04, 0.04, 0.03), steel);
    counterweight.castShadow = true;
    counterweight.position.copy(armPoint(-0.1, 0, 0));
    counterweight.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(RADIAL, NORMAL, U));
    armGroup.add(counterweight);

    const stand = new Group();
    const post = (u: number): Mesh => {
      const height = PIVOT.y - 2.62;
      const m = new Mesh(new BoxGeometry(0.03, height, 0.012), brass);
      m.position.copy(PIVOT).addScaledVector(U, u);
      m.position.y = 2.62 + height / 2;
      m.quaternion.setFromAxisAngle(Y, -Math.atan2(D.z, D.x));
      m.castShadow = true;
      return m;
    };
    const axle = new Mesh(new CylinderGeometry(0.005, 0.005, 1, 12), steel);
    axle.castShadow = true;
    axle.position.copy(PIVOT);
    axle.scale.y = 0.14;
    axle.quaternion.setFromUnitVectors(Y, U);
    const base = new Mesh(new BoxGeometry(0.9, 0.02, 0.24), wood);
    base.position.copy(PIVOT).addScaledVector(D, -0.1);
    base.position.y = 2.61;
    base.quaternion.setFromAxisAngle(Y, -Math.atan2(D.z, D.x));
    base.castShadow = true;
    base.receiveShadow = true;
    stand.add(post(0.07), post(-0.07), axle, base);
    ctx.root.add(stand);

    const springAnchor = PIVOT.clone().addScaledVector(D, 0.1).addScaledVector(Y, -0.22).addScaledVector(U, 0.065);
    const tailHook = armPoint(-0.09, 0, 0.065);
    const spring = new Spring({ coils: 14, radius: 0.008, wireRadius: 0.0012, restLength: 0.19, stiffness: 120 }, steel);
    spring.mesh.traverse((object) => {
      if (object instanceof Mesh) object.castShadow = true;
    });
    ctx.root.add(spring.mesh);

    const latch = new Mesh(new BoxGeometry(0.012, 0.012, 0.03), steel);
    latch.castShadow = true;
    ctx.root.add(latch);
    const latchHome = PIVOT.clone().add(armPoint(ARM_LENGTH - 0.03, -0.0125 - 2 * CUP.floor - 0.014, 0.03));

    const gateMesh = boxMesh(gateSolid, steel);
    ctx.root.add(gateMesh);

    let armBody: RAPIER.RigidBody | null = null;
    let cupParts: RAPIER.Collider[] = [];
    let cupSolid = true;
    const setCupSolid = (on: boolean): void => {
      cupSolid = on;
      for (const c of cupParts) c.setEnabled(on);
    };
    let gateBody: RAPIER.RigidBody | null = null;

    // The state of the moving parts; `reset` puts it back.
    let phase: "ready" | "swinging" | "held" | "winding" = "ready";
    let angle = 0;
    let speed = 0;
    let timer = 0;
    let dwell = 0;
    let throws = 0;
    let gate = 0;
    let gateDwell = 0;
    let gateClear = 0;
    let gateWanted = false;
    const inNet = new Set<number>();

    const rotation = new Quaternion();
    const place = (): void => {
      rotation.setFromAxisAngle(AXIS, angle);
    };

    const marblePositions = (): { id: number; p: RAPIER.Vector; v: RAPIER.Vector }[] =>
      ctx.marbles().map((m) => ({ id: m.id, p: m.body.translation(), v: m.body.linvel() }));

    const inCup = (p: RAPIER.Vector): boolean => {
      const rel = new Vector3(p.x, p.y, p.z).sub(PIVOT);
      const r = rel.dot(RADIAL);
      const n = rel.dot(NORMAL);
      const u = rel.dot(U);
      return r > CUP_ZONE.inner && r < CUP_ZONE.outer && Math.abs(u) < CUP_ZONE.across && n > CUP_ZONE.below && n < CUP_ZONE.above;
    };

    const stepArm = (dt: number, marbles: ReturnType<typeof marblePositions>): void => {
      if (phase === "ready") {
        const held = marbles.some(({ p, v }) => inCup(p) && Math.hypot(v.x, v.y, v.z) < TRIP_SPEED);
        dwell = held ? dwell + dt : 0;
        if (dwell >= TRIP_DWELL) {
          phase = "swinging";
          speed = 0;
          dwell = 0;
          rt.audio.impulse(PIVOT, { preset: "clank", pitch: 0.7, gain: 1 });
        }
      } else if (phase === "swinging") {
        speed += SPRING_RATE * (SWEEP - angle) * dt;
        angle += speed * dt;
        if (angle >= SWEEP) {
          angle = SWEEP;
          speed = 0;
          phase = "held";
          timer = 0;
          throws += 1;
          // The marble has left the cup by now. The cup lets go of it, so the contact solver cannot catch it on the cup it just left.
          setCupSolid(false);
          rt.audio.impulse(CUP_REST, { preset: "tick", pitch: 0.6, gain: 1 });
        }
      } else if (phase === "held") {
        timer += dt;
        if (timer >= CUP_CLEAR && !cupSolid) setCupSolid(true);
        if (timer >= HOLD_TIME) phase = "winding";
      } else {
        angle -= WIND_RATE * dt;
        if (angle <= 0) {
          angle = 0;
          phase = "ready";
          dwell = 0;
        }
      }
      place();
      armBody?.setNextKinematicRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w });
    };

    const nearGate = (p: RAPIER.Vector, reach: number): boolean =>
      Math.abs(p.x - EXIT.x) < NET.throat && p.z < GATE_REST_Z + reach && p.z > NET.gateZ - 0.03 && p.y < NET.floorY + 0.06 + (p.z - NET.gateZ);

    const stepGate = (dt: number, marbles: ReturnType<typeof marblePositions>): void => {
      const waiting = marbles.some(({ p, v }) => nearGate(p, 0.03) && Math.abs(p.x - EXIT.x) < GATE_CENTRE && Math.hypot(v.x, v.y, v.z) < GATE_SPEED);
      const present = marbles.some(({ p }) => nearGate(p, 0.15));
      gateDwell = waiting ? gateDwell + dt : 0;
      gateClear = present ? 0 : gateClear + dt;
      if (!gateWanted && gateDwell >= GATE_DWELL) {
        gateWanted = true;
        rt.audio.impulse(gateCentre, { preset: "tick", pitch: 0.9, gain: 0.6 });
      } else if (gateWanted && gateClear >= GATE_CLEAR) gateWanted = false;
      gate = Math.min(1, Math.max(0, gate + (gateWanted ? 1 : -1) * (dt / GATE_TRAVEL)));
      gateBody?.setNextKinematicTranslation({ x: gateCentre.x, y: gateCentre.y - GATE.drop * gate, z: gateCentre.z });
    };

    const landings = (marbles: ReturnType<typeof marblePositions>): void => {
      for (const { id, p } of marbles) {
        const inside = p.x > NET.west && p.x < NET.east && p.z > NET.gateZ && p.z < NET.south && p.y < NET.floorY + 0.3;
        if (inside && !inNet.has(id)) rt.audio.impulse({ x: p.x, y: p.y, z: p.z }, { preset: "tick", pitch: 0.8, gain: 0.7 });
        if (inside) inNet.add(id);
        else inNet.delete(id);
      }
    };

    return {
      build(world) {
        addRail(rapier, world, ENTRY_RAIL);
        addRail(rapier, world, EXIT_RAIL);
        const frame = world.createRigidBody(rapier.RigidBodyDesc.fixed());
        for (const s of fixed) addSolid(rapier, world, frame, s);

        armBody = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(PIVOT.x, PIVOT.y, PIVOT.z));
        const body = armBody;
        cupParts = [...arm.cup, arm.bar].map((s) => addSolid(rapier, world, body, s));
        cupSolid = true;

        gateBody = world.createRigidBody(
          rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(gateCentre.x, gateCentre.y, gateCentre.z),
        );
        addSolid(rapier, world, gateBody, solid(new Vector3(), new Vector3(GATE.halfWidth, GATE.halfHeight, GATE.halfDepth)));
      },
      reset() {
        phase = "ready";
        cupSolid = true;
        angle = 0;
        speed = 0;
        timer = 0;
        dwell = 0;
        throws = 0;
        gate = 0;
        gateDwell = 0;
        gateClear = 0;
        gateWanted = false;
        inNet.clear();
        place();
      },
      step(dt) {
        const marbles = marblePositions();
        stepArm(dt, marbles);
        stepGate(dt, marbles);
        landings(marbles);
      },
      sync() {
        armGroup.quaternion.copy(rotation);
        const hook = tailHook.clone().applyQuaternion(rotation).add(PIVOT);
        const axis = hook.clone().sub(springAnchor);
        spring.setLength(axis.length());
        spring.mesh.position.copy(springAnchor);
        spring.mesh.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), axis.normalize());
        latch.position.copy(latchHome).addScaledVector(U, phase === "ready" ? 0 : 0.04);
        latch.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(RADIAL, NORMAL, U));
        gateMesh.position.set(gateCentre.x, gateCentre.y - GATE.drop * gate, gateCentre.z);
      },
      metrics() {
        return { armAngle: angle, throws, gate };
      },
    };
  },
};

/** A net of thin cords over the tall east wall of the tray, where the thrown marble lands. */
function cordNet(material: Material): InstancedMesh {
  const columns = 9;
  const rows = 6;
  const z0 = NET.funnelStart;
  const z1 = NET.south;
  const top = 0.22;
  const mesh = new InstancedMesh(new CylinderGeometry(0.0012, 0.0012, 1, 6), material, columns + rows);
  const matrix = new Matrix4();
  const position = new Vector3();
  const quaternion = new Quaternion();
  const scale = new Vector3();
  const x = NET.east - NET.thickness - 0.002;
  let n = 0;
  for (let i = 0; i < columns; i++) {
    const z = z0 + ((z1 - z0) * i) / (columns - 1);
    position.set(x, floorTop(z) + top / 2, z);
    quaternion.identity();
    scale.set(1, top, 1);
    mesh.setMatrixAt(n++, matrix.compose(position, quaternion, scale));
  }
  for (let j = 0; j < rows; j++) {
    const z = (z0 + z1) / 2;
    position.set(x, floorTop(z) + (top * (j + 0.5)) / rows, z);
    quaternion.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    scale.set(1, z1 - z0, 1);
    mesh.setMatrixAt(n++, matrix.compose(position, quaternion, scale));
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  return mesh;
}
