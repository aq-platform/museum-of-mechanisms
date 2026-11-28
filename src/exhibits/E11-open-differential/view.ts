import { BoxGeometry, CylinderGeometry, Group, Mesh } from "three";
import type { BufferGeometry, Material } from "three";
import { Gear, createShaft, meshedAngle } from "../../lib/parts";
import type { ExhibitView, ViewContext } from "../types";
import { bevelGeometry } from "./bevel";
import { PINION_TEETH, RING_TEETH, SIDE_TEETH, SPIDER_TEETH } from "./model";
import type { DifferentialModel } from "./model";

const AXLE_HEIGHT = 0.65;
const BEVEL_MODULE = 0.016;
const BEVEL_FACE = 0.04;
const SPUR_MODULE = 0.012;
const SPUR_THICKNESS = 0.04;
const RING_X = 0.15;
const WHEEL_X = 0.74;
const WHEEL_RADIUS = 0.22;
/** Centre distance of the ring gear and its pinion, and so the drive shaft's height, below the axle line. */
const DRIVE_DROP = ((RING_TEETH + PINION_TEETH) * SPUR_MODULE) / 2;
const DRIVE_HEIGHT = AXLE_HEIGHT - DRIVE_DROP;
const TWO_PI = Math.PI * 2;
/** One tick of the drive for every this many ring-gear teeth that pass the pinion. */
const TICK_TEETH = 5;

function mesh(geometry: BufferGeometry, material: Material): Mesh {
  const m = new Mesh(geometry, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function wheel(ctx: ViewContext): { group: Group; tyre: Mesh } {
  const group = new Group();
  const tyre = mesh(new CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.07, 40), ctx.materials.get("wood"));
  tyre.rotation.z = Math.PI / 2;
  const rim = mesh(new CylinderGeometry(WHEEL_RADIUS * 0.7, WHEEL_RADIUS * 0.7, 0.08, 32), ctx.materials.get("steel"));
  rim.rotation.z = Math.PI / 2;
  // A brass paddle on the face, so the turning can be seen and counted.
  const paddle = mesh(new BoxGeometry(0.09, WHEEL_RADIUS * 1.5, 0.035), ctx.materials.get("brass"));
  paddle.rotation.y = Math.PI / 2;
  paddle.position.x = 0.05;
  group.add(tyre, rim, paddle);
  return { group, tyre };
}

export function createView(ctx: ViewContext, model: DifferentialModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  const base = mesh(new BoxGeometry(1.7, 0.06, 0.7), materials.get("wood"));
  base.position.set(0, 0.03, 0);
  root.add(base);
  const post = (x: number, top: number): void => {
    const p = mesh(new BoxGeometry(0.06, top - 0.06, 0.1), materials.get("wood"));
    p.position.set(x, 0.06 + (top - 0.06) / 2, 0);
    root.add(p);
  };
  post(-0.5, AXLE_HEIGHT - 0.03);
  post(0.55, AXLE_HEIGHT - 0.03);
  post(0.08, DRIVE_HEIGHT - 0.01);
  post(0.45, DRIVE_HEIGHT - 0.01);

  const machine = new Group();
  machine.position.y = AXLE_HEIGHT;
  root.add(machine);

  // Axles and wheels.
  const axleLeft = createShaft(0.8, 0.03, materials.get("steel"));
  const axleRight = createShaft(0.8, 0.03, materials.get("steel"));
  axleLeft.rotation.y = Math.PI / 2;
  axleRight.rotation.y = Math.PI / 2;
  const leftAxle = new Group();
  const rightAxle = new Group();
  axleLeft.position.x = -0.4;
  axleRight.position.x = 0.4;
  leftAxle.add(axleLeft);
  rightAxle.add(axleRight);
  const leftWheel = wheel(ctx);
  const rightWheel = wheel(ctx);
  leftWheel.group.position.x = -WHEEL_X;
  rightWheel.group.position.x = WHEEL_X;
  leftAxle.add(leftWheel.group);
  rightAxle.add(rightWheel.group);

  // Side gears are fixed to their axles: they turn with the wheels.
  const sidePitch = Math.atan2(SIDE_TEETH, SPIDER_TEETH);
  const spiderPitch = Math.atan2(SPIDER_TEETH, SIDE_TEETH);
  const sideGeometry = bevelGeometry({ teeth: SIDE_TEETH, module: BEVEL_MODULE, pitchAngle: sidePitch, face: BEVEL_FACE });
  const spiderGeometry = bevelGeometry({ teeth: SPIDER_TEETH, module: BEVEL_MODULE, pitchAngle: spiderPitch, face: BEVEL_FACE });
  spiderGeometry.rotateZ(Math.PI / SPIDER_TEETH);
  // Tooth 0 of a side gear points at the spiders (+z); a spider's gaps face the side gears (±x), so that the teeth interleave.
  const leftSide = mesh(sideGeometry, materials.get("brass"));
  leftSide.rotation.y = -Math.PI / 2;
  const rightSide = mesh(sideGeometry, materials.get("brass"));
  rightSide.rotation.y = Math.PI / 2;
  leftAxle.add(leftSide);
  rightAxle.add(rightSide);

  // The cage turns with the ring gear and carries the spiders.
  const carrier = new Group();
  const cageGroup = new Group();
  const cage = mesh(new CylinderGeometry(0.2, 0.2, 0.34, 40), materials.get("steel"));
  cage.rotation.z = Math.PI / 2;
  const pin = mesh(new CylinderGeometry(0.012, 0.012, 0.3, 14), materials.get("steel"));
  pin.rotation.x = Math.PI / 2;
  cageGroup.add(cage, pin);
  const spiders = new Group();
  const spiderMeshes: Mesh[] = [];
  for (const side of [1, -1]) {
    const mount = new Group();
    if (side < 0) mount.rotation.x = Math.PI;
    const spider = mesh(spiderGeometry, materials.get("brass"));
    mount.add(spider);
    spiders.add(mount);
    spiderMeshes.push(spider);
  }
  carrier.add(cageGroup, spiders);
  machine.add(leftAxle, rightAxle, carrier);

  // Ring gear and pinion: spur gears about the axle line and a parallel shaft below it.
  const ringSpec = { teeth: RING_TEETH, module: SPUR_MODULE };
  const pinionSpec = { teeth: PINION_TEETH, module: SPUR_MODULE };
  const ring = new Gear(ringSpec, materials.get("steel"), { thickness: SPUR_THICKNESS, bore: 0.2 });
  const pinion = new Gear(pinionSpec, materials.get("brass"), { thickness: SPUR_THICKNESS });
  const ringHolder = new Group();
  ringHolder.rotation.y = Math.PI / 2;
  ringHolder.position.x = RING_X;
  ringHolder.add(ring.mesh);
  const pinionHolder = new Group();
  pinionHolder.rotation.y = Math.PI / 2;
  pinionHolder.position.set(RING_X, -DRIVE_DROP, 0);
  pinionHolder.add(pinion.mesh);
  const driveShaft = createShaft(0.5, 0.02, materials.get("steel"));
  driveShaft.rotation.y = Math.PI / 2;
  const crank = mesh(new BoxGeometry(0.03, 0.12, 0.03), materials.get("brass"));
  crank.position.set(0.22, 0.05, 0);
  const driveGroup = new Group();
  driveGroup.position.set(0.3, -DRIVE_DROP, 0);
  driveGroup.add(driveShaft, crank);
  machine.add(ringHolder, pinionHolder, driveGroup);

  // Brake shoes press on the wheels; the pedal closes the gap.
  const shoe = (x: number): Group => {
    const group = new Group();
    const pad = mesh(new BoxGeometry(0.1, 0.05, 0.06), materials.get("brass"));
    const stem = mesh(new BoxGeometry(0.03, 0.3, 0.03), materials.get("steel"));
    stem.position.y = -0.175;
    group.add(pad, stem);
    group.position.set(x, -WHEEL_RADIUS - 0.05, 0);
    return group;
  };
  const leftBrake = shoe(-WHEEL_X);
  const rightBrake = shoe(WHEEL_X);
  machine.add(leftBrake, rightBrake);

  ctx.part("drivePinion", pinionHolder);
  ctx.part("ringGear", ringHolder);
  ctx.part("carrier", cageGroup);
  ctx.part("spiderGears", spiders);
  ctx.part("leftSideGear", leftSide);
  ctx.part("rightSideGear", rightSide);
  ctx.part("leftWheel", leftWheel.group);
  ctx.part("rightWheel", rightWheel.group);
  ctx.part("leftBrake", leftBrake);
  ctx.part("rightBrake", rightBrake);

  const whir = ctx.audio.loop(carrier, { preset: "whir", rate: 0, gain: 0 });
  let lastTick = Math.floor((model.carrierAngle * RING_TEETH) / TWO_PI / TICK_TEETH);
  let lastHeld = model.leftHeld || model.rightHeld;

  const sync = (): void => {
    const c = model.carrierAngle;
    carrier.rotation.x = c;
    leftAxle.rotation.x = model.leftAngle;
    rightAxle.rotation.x = model.rightAngle;
    for (const s of spiderMeshes) s.rotation.z = model.spiderAngle;
    ring.setAngle(c);
    // The pinion rolls on the ring's pitch circle; the ring's outline frame is turned a quarter turn by its holder.
    pinion.setAngle(meshedAngle(RING_TEETH, PINION_TEETH, c, -Math.PI / 2));
    driveGroup.rotation.x = pinion.angle;
    const gap = (held: boolean, drag: number): number => 0.05 * (1 - (held ? 1 : drag));
    leftBrake.position.y = -WHEEL_RADIUS - 0.025 - gap(model.leftHeld, model.leftDrag);
    rightBrake.position.y = -WHEEL_RADIUS - 0.025 - gap(model.rightHeld, model.rightDrag);

    const tick = Math.floor((c * RING_TEETH) / TWO_PI / TICK_TEETH);
    if (tick !== lastTick) {
      lastTick = tick;
      if (ctx.state.playing) ctx.audio.impulse(ring.mesh, { preset: "tick", pitch: 0.8 + model.carrierSpeed / 16, gain: 0.35 });
    }
    const held = model.leftHeld || model.rightHeld;
    if (held && !lastHeld && model.carrierSpeed > 0 && ctx.state.playing) ctx.audio.impulse(model.leftHeld ? leftBrake : rightBrake, { preset: "clank", pitch: 1, gain: 0.5 });
    lastHeld = held;
    whir.update({ rate: ctx.state.playing ? model.carrierSpeed / 4 : 0, gain: ctx.state.playing ? 0.1 : 0 });
  };
  sync();

  return {
    root,
    sync,
    setCutaway(on) {
      cage.visible = !on;
    },
  };
}
