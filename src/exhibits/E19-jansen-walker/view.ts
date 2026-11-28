import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import type { BufferGeometry } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { CRANK_SPEED_MAX, GROUND, JOINT, JOINTS_PER_LEG, LEG_COUNT, PIVOT } from "./model";
import type { WalkerModel } from "./model";

const TRACK_LENGTH = 6.8;
const TRACK_WIDTH = 1.4;
const TRACK_THICKNESS = 0.05;
const FOOT_HEIGHT = 0.03;
/** Where the crankshaft axis stands above the plinth top when the lowest foot touches the track. */
const HIP_HEIGHT = TRACK_THICKNESS + FOOT_HEIGHT - GROUND;
const SLOT = 0.09;
const LAYER = 0.006;
const BAR_THICKNESS = 0.005;
const BAR_WIDTH = 0.014;
const PLATE_X = 0.56;
const SHAFT_END = 0.98;
const ARM_X = 0.037;

/** The ten links of a leg, from one end to the other (-1 is the fixed pivot), in the order of their layers across the leg. */
const LINKS: readonly (readonly [number, number])[] = [
  [-1, JOINT.p1],
  [JOINT.crank, JOINT.p1],
  [-1, JOINT.p2],
  [JOINT.crank, JOINT.p2],
  [JOINT.p1, JOINT.p3],
  [JOINT.p2, JOINT.p3],
  [JOINT.p1, JOINT.p4],
  [JOINT.p3, JOINT.p4],
  [JOINT.p1, JOINT.foot],
  [JOINT.p4, JOINT.foot],
];
const PIN_JOINTS = [JOINT.p1, JOINT.p2, JOINT.p3, JOINT.p4] as const;

const slotX = (leg: number): number => (leg - (LEG_COUNT - 1) / 2) * SLOT;

export function createView(ctx: ViewContext, model: WalkerModel): ExhibitView {
  const brass = ctx.materials.get("brass");
  const steel = ctx.materials.get("steel");
  const wood = ctx.materials.get("wood");
  const root = new Group();

  // The track stays still while the walker moves along it.
  const slab = new Mesh(new BoxGeometry(TRACK_WIDTH, TRACK_THICKNESS, TRACK_LENGTH), wood);
  slab.position.y = TRACK_THICKNESS / 2;
  const stripGeometry = new BoxGeometry(0.03, 0.006, TRACK_LENGTH - 0.2);
  const track = new Group();
  track.add(slab);
  for (const x of [-0.55, 0.55]) {
    const strip = new Mesh(stripGeometry, steel);
    strip.position.set(x, TRACK_THICKNESS + 0.003, 0);
    track.add(strip);
  }

  const walker = new Group();
  walker.position.y = HIP_HEIGHT;

  // Body: an end plate on each side joining the crankshaft to the pivot shaft.
  const pivotShaft = new Mesh(new CylinderGeometry(0.012, 0.012, 2 * PLATE_X + 0.06, 16).rotateZ(Math.PI / 2), steel);
  pivotShaft.position.set(0, PIVOT.y, PIVOT.x);
  const plateGeometry = new BoxGeometry(0.03, 0.2, -PIVOT.x + 0.2);
  const body = new Group();
  body.add(pivotShaft);
  for (const side of [-1, 1]) {
    const plate = new Mesh(plateGeometry, wood);
    plate.position.set(side * PLATE_X, PIVOT.y / 2, PIVOT.x / 2 - 0.02);
    body.add(plate);
  }

  // Crankshaft: the shaft, a crank arm and pin for each leg.
  const shaft = new Mesh(new CylinderGeometry(0.014, 0.014, SHAFT_END + PLATE_X + 0.06, 16).rotateZ(Math.PI / 2), steel);
  shaft.position.x = (SHAFT_END - PLATE_X - 0.06) / 2;
  const arms = new InstancedMesh(barGeometry(), brass, LEG_COUNT);
  const crankPins = new InstancedMesh(pinGeometry(0.009, 0.06), steel, LEG_COUNT);
  const crankshaft = new Group();
  crankshaft.add(shaft, arms, crankPins);

  // Legs: ten links and four pins each. Feet: a pad on the end of every leg.
  const bars = new InstancedMesh(barGeometry(), brass, LEG_COUNT * LINKS.length);
  const pins = new InstancedMesh(pinGeometry(0.008, 0.068), steel, LEG_COUNT * PIN_JOINTS.length);
  for (const m of [arms, crankPins, bars, pins]) m.frustumCulled = false;
  const legs = new Group();
  legs.add(bars, pins);
  const padGeometry = new CylinderGeometry(0.03, 0.026, FOOT_HEIGHT, 18);
  const feet = new Group();
  const pads: Mesh[] = [];
  for (let leg = 0; leg < LEG_COUNT; leg++) {
    const pad = new Mesh(padGeometry, brass);
    pads.push(pad);
    feet.add(pad);
  }

  // Motor: a casing over the gear train at the end of the crankshaft; the cutaway removes the casing.
  const casing = new Mesh(new BoxGeometry(0.3, 0.3, 0.3), wood);
  const gear = new Mesh(new CylinderGeometry(0.1, 0.1, 0.04, 20, 1).rotateZ(Math.PI / 2), brass);
  const pinion = new Mesh(new CylinderGeometry(0.04, 0.04, 0.04, 12).rotateZ(Math.PI / 2), steel);
  pinion.position.set(0, 0, -0.14);
  const motor = new Group();
  motor.add(casing, gear, pinion);
  motor.position.set(PLATE_X + 0.2, 0, 0);
  casing.position.x = 0.1;

  walker.add(body, crankshaft, legs, feet, motor);
  root.add(track, walker);
  ctx.part("track", track);
  ctx.part("body", body);
  ctx.part("crankshaft", crankshaft);
  ctx.part("legs", legs);
  ctx.part("feet", feet);
  ctx.part("motor", motor);

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const turn = new Vector3(1, 0, 0);
  const middle = new Vector3();
  const stretch = new Vector3();
  const unit = new Vector3(1, 1, 1);

  /** A bar between two points of the leg plane (z along the track, y up) at hall position `x`. */
  function lay(mesh: InstancedMesh, index: number, x: number, z1: number, y1: number, z2: number, y2: number): void {
    const dz = z2 - z1;
    const dy = y2 - y1;
    quaternion.setFromAxisAngle(turn, -Math.atan2(dy, dz));
    middle.set(x, (y1 + y2) / 2, (z1 + z2) / 2);
    stretch.set(1, 1, Math.max(Math.hypot(dz, dy), 1e-4));
    mesh.setMatrixAt(index, matrix.compose(middle, quaternion, stretch));
  }

  function put(mesh: InstancedMesh, index: number, x: number, z: number, y: number): void {
    quaternion.identity();
    middle.set(x, y, z);
    mesh.setMatrixAt(index, matrix.compose(middle, quaternion, unit));
  }

  let footfalls = model.footfalls;
  function sync(): void {
    walker.position.z = model.position;
    const j = model.joints;
    for (let leg = 0; leg < LEG_COUNT; leg++) {
      const base = leg * JOINTS_PER_LEG * 2;
      const x = slotX(leg);
      const zOf = (id: number): number => (id < 0 ? PIVOT.x : (j[base + id * 2] as number));
      const yOf = (id: number): number => (id < 0 ? PIVOT.y : (j[base + id * 2 + 1] as number));
      for (let n = 0; n < LINKS.length; n++) {
        const [from, to] = LINKS[n] as readonly [number, number];
        lay(bars, leg * LINKS.length + n, x + (n - (LINKS.length - 1) / 2) * LAYER, zOf(from), yOf(from), zOf(to), yOf(to));
      }
      for (let n = 0; n < PIN_JOINTS.length; n++) {
        const id = PIN_JOINTS[n] as number;
        put(pins, leg * PIN_JOINTS.length + n, x, zOf(id), yOf(id));
      }
      lay(arms, leg, x + ARM_X, 0, 0, zOf(JOINT.crank), yOf(JOINT.crank));
      put(crankPins, leg, x + 0.01, zOf(JOINT.crank), yOf(JOINT.crank));
      (pads[leg] as Mesh).position.set(x, yOf(JOINT.foot) - FOOT_HEIGHT / 2, zOf(JOINT.foot));
    }
    for (const m of [arms, crankPins, bars, pins]) m.instanceMatrix.needsUpdate = true;
    gear.rotation.x = model.shaftAngle;
    pinion.rotation.x = -3 * model.shaftAngle;
    if (model.footfalls !== footfalls) {
      footfalls = model.footfalls;
      ctx.audio.impulse(feet, { preset: "tick", pitch: 0.8 + (0.4 * model.crankSpeed) / CRANK_SPEED_MAX, gain: 0.5 });
    }
  }

  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      casing.visible = !on;
    },
  };
}

/** A unit-length bar along z, thin across the hall and narrow in height; scaled to length by its instance. */
function barGeometry(): BufferGeometry {
  return new BoxGeometry(BAR_THICKNESS, BAR_WIDTH, 1);
}

/** A pin across the hall (along x). */
function pinGeometry(radius: number, length: number): BufferGeometry {
  return new CylinderGeometry(radius, radius, length, 12).rotateZ(Math.PI / 2);
}
