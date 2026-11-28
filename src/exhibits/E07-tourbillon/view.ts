import { BoxGeometry, CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Path, Shape, TorusGeometry, TubeGeometry, Vector3 } from "three";
import type { BufferGeometry, Material, Object3D } from "three";
import { Gear } from "../../lib/parts/gear";
import { meshedAngle } from "../../lib/parts/involute";
import type { GearSpec } from "../../lib/parts/involute";
import type { ExhibitView, ViewContext } from "../types";
import { CAGE_GEAR_TEETH, ESCAPE_MODULE, ESCAPE_TEETH, FIXED_TEETH, PINION_TEETH, THIRD_TEETH, TRAIN_MODULE } from "./model";
import type { TourbillonModel } from "./model";

/** Everything is drawn in model metres and the whole machine is scaled up so visitors can see it. */
const SCALE = 1.7;
const BASE = { width: 1.6, height: 0.06, depth: 1.6 };

/** Heights of the layers, in model metres above the mainplate. */
const Y_GEARS = 0.04;
const Y_COVER = 0.07;
const Y_CAGE_LOW = 0.1;
const Y_FIXED = 0.16;
const Y_LEVER = 0.21;
const Y_SPRING = 0.24;
const Y_BALANCE = 0.27;
const Y_CAGE_HIGH = 0.36;

const FIXED = (FIXED_TEETH * ESCAPE_MODULE) / 2;
const PINION = (PINION_TEETH * ESCAPE_MODULE) / 2;
/** Distances between the axes of the meshed pairs. */
const ORBIT = FIXED + PINION;
const TRAIN_DISTANCE = ((CAGE_GEAR_TEETH + THIRD_TEETH) * TRAIN_MODULE) / 2;
const GEAR_THICKNESS = 0.016;

const ESCAPE_ROOT = 0.055;
const ESCAPE_TIP = 0.07;
const PALLET_ANGLE = (18 * Math.PI) / 180;
const PALLET_RADIUS = 0.0735;
/** Position of the lever pivot and the balance axis in the cage's frame, along its x axis. */
const LEVER_X = 0.06;
const BALANCE_X = -0.07;
const PIN_RADIUS = 0.034;
/** Angle from a tooth's root to its tip, radians: the pushing face is nearly radial. */
const TOOTH_TIP_ANGLE = 0.05;
/** Turns the escape wheel so a tooth tip rests on the entry pallet when the wheel has not yet advanced. */
const TOOTH_PHASE = (1.5 * Math.PI) / 180;

const place = (o: Object3D, u: number, y: number, v: number): void => void o.position.set(u, y, -v);

/** A holder that lays an object built in the (u, v) plane with its axis along z flat, axis up. */
function flat(child: Object3D): Group {
  const holder = new Group();
  holder.rotation.x = -Math.PI / 2;
  holder.add(child);
  return holder;
}

/** A bar along u in the plane, centred on (u, v) and turned by `angle`. */
function bar(length: number, thickness: number, width: number, material: Material, u: number, y: number, v: number, angle = 0): Mesh {
  const m = new Mesh(new BoxGeometry(length, thickness, width), material);
  place(m, u, y, v);
  m.rotation.y = angle;
  return m;
}

/** A vertical cylinder from height y0 to y1. */
function column(radius: number, y0: number, y1: number, material: Material, u: number, v: number): Mesh {
  const m = new Mesh(new CylinderGeometry(radius, radius, y1 - y0, 24), material);
  place(m, u, (y0 + y1) / 2, v);
  return m;
}

function flatDisc(radius: number, thickness: number, material: Material, u: number, y: number, v: number): Mesh {
  return column(radius, y - thickness / 2, y + thickness / 2, material, u, v);
}

function annulus(outer: number, inner: number, thickness: number, material: Material): Mesh {
  const shape = new Shape();
  shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
  const hole = new Path();
  hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geometry = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 48 });
  geometry.translate(0, 0, -thickness / 2);
  return new Mesh(geometry, material);
}

function escapeWheelGeometry(): BufferGeometry {
  const pitch = (2 * Math.PI) / ESCAPE_TEETH;
  const shape = new Shape();
  const at = (r: number, a: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)];
  for (let i = 0; i < ESCAPE_TEETH; i++) {
    const a = i * pitch;
    const [rx, ry] = at(ESCAPE_ROOT, a);
    const [tx, ty] = at(ESCAPE_TIP, a + TOOTH_TIP_ANGLE);
    if (i === 0) shape.moveTo(rx, ry);
    else shape.lineTo(rx, ry);
    shape.lineTo(tx, ty);
  }
  shape.closePath();
  // Five round windows lighten the wheel.
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    const hole = new Path();
    hole.absarc(0.034 * Math.cos(a), 0.034 * Math.sin(a), 0.011, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  const geometry = new ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: false });
  geometry.translate(0, 0, -0.003);
  return geometry;
}

function hairspringGeometry(): BufferGeometry {
  const points: Vector3[] = [];
  const turns = 5;
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    const a = 2 * Math.PI * turns * t;
    const r = 0.012 + 0.042 * t;
    points.push(new Vector3(r * Math.cos(a), 0, -r * Math.sin(a)));
  }
  return new TubeGeometry(new CatmullRomCurve3(points), 360, 0.0015, 5);
}

export function createView(ctx: ViewContext, model: TourbillonModel): ExhibitView {
  const brass = ctx.materials.get("brass");
  const steel = ctx.materials.get("steel");
  const wood = ctx.materials.get("wood");
  const root = new Group();

  const base = new Mesh(new BoxGeometry(BASE.width, BASE.height, BASE.depth), wood);
  base.position.y = BASE.height / 2;
  const machine = new Group();
  machine.position.y = BASE.height;
  machine.scale.setScalar(SCALE);
  root.add(base, machine);

  // The mainplate carries the posts of the stationary wheel and of the third wheel, and a ring of minute marks.
  const mainplate = new Group();
  const plate = column(0.4, 0, 0.012, brass, 0, 0);
  const centrePost = column(0.02, 0.012, Y_FIXED + GEAR_THICKNESS / 2 + 0.004, steel, 0, 0);
  const thirdPost = column(0.006, 0.012, Y_GEARS + GEAR_THICKNESS / 2 + 0.004, steel, -TRAIN_DISTANCE, 0);
  mainplate.add(plate, centrePost, thirdPost);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    mainplate.add(bar(i % 3 === 0 ? 0.04 : 0.022, 0.004, 0.006, steel, 0.37 * Math.cos(a), 0.014, 0.37 * Math.sin(a), a));
  }
  machine.add(mainplate);

  // The case ring and the cover over the going train hide the train until the cutaway.
  const caseGroup = new Group();
  const ring = new Mesh(new TorusGeometry(0.42, 0.012, 10, 96), brass);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.02;
  const cover = annulus(0.215, 0.036, 0.006, brass);
  cover.rotation.x = -Math.PI / 2;
  cover.position.y = Y_COVER;
  caseGroup.add(ring, cover);
  machine.add(caseGroup);

  // The stationary wheel never turns; the escape pinion rolls round it.
  const fixedSpec: GearSpec = { teeth: FIXED_TEETH, module: ESCAPE_MODULE };
  const pinionSpec: GearSpec = { teeth: PINION_TEETH, module: ESCAPE_MODULE };
  const fixedGear = new Gear(fixedSpec, steel, { thickness: GEAR_THICKNESS, bore: 0.024 });
  const fixedWheel = flat(fixedGear.mesh);
  fixedWheel.position.y = Y_FIXED;
  machine.add(fixedWheel);

  // The going train: the third wheel turns the cage's own gear.
  const cageGearSpec: GearSpec = { teeth: CAGE_GEAR_TEETH, module: TRAIN_MODULE };
  const thirdSpec: GearSpec = { teeth: THIRD_TEETH, module: TRAIN_MODULE };
  const thirdGear = new Gear(thirdSpec, steel, { thickness: GEAR_THICKNESS, bore: 0.006 });
  const third = flat(thirdGear.mesh);
  place(third, -TRAIN_DISTANCE, Y_GEARS, 0);
  machine.add(third);

  // Everything that turns with the cage.
  const cageFrame = new Group();
  machine.add(cageFrame);
  const cageGear = flat(new Gear(cageGearSpec, brass, { thickness: GEAR_THICKNESS, bore: 0.032 }).mesh);
  cageGear.position.y = Y_GEARS;
  cageFrame.add(cageGear);

  const cage = new Group();
  const hub = column(0.03, 0.02, Y_CAGE_LOW + 0.015, brass, 0, 0);
  const lowerRing = annulus(0.34, 0.25, 0.012, brass);
  lowerRing.rotation.x = -Math.PI / 2;
  lowerRing.position.y = Y_CAGE_LOW;
  const upperRing = annulus(0.34, 0.25, 0.012, brass);
  upperRing.rotation.x = -Math.PI / 2;
  upperRing.position.y = Y_CAGE_HIGH;
  cage.add(hub, lowerRing, upperRing);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / 3;
    cage.add(bar(0.22, 0.012, 0.016, brass, 0.14 * Math.cos(a), Y_CAGE_LOW, 0.14 * Math.sin(a), a));
    cage.add(column(0.009, Y_CAGE_LOW, Y_CAGE_HIGH, steel, 0.295 * Math.cos(a), 0.295 * Math.sin(a)));
  }
  // A pointer on the cage reads against the minute marks.
  cage.add(bar(0.06, 0.008, 0.012, steel, 0.37, Y_CAGE_LOW + 0.01, 0));
  cageFrame.add(cage);

  // The escape pinion and wheel turn on one staff, carried by the cage.
  const escape = new Group();
  const pinionGear = new Gear(pinionSpec, steel, { thickness: GEAR_THICKNESS });
  const pinion = flat(pinionGear.mesh);
  pinion.position.y = Y_FIXED - Y_LEVER;
  const staff = column(0.004, Y_FIXED - 0.01 - Y_LEVER, 0.012, steel, 0, 0);
  const wheelMesh = new Mesh(escapeWheelGeometry(), steel);
  wheelMesh.rotation.z = TOOTH_PHASE;
  escape.add(pinion, staff, flat(wheelMesh));
  place(escape, ORBIT, Y_LEVER, 0);
  cageFrame.add(escape);

  // The pallet lever swings on a pivot between the escape wheel and the balance.
  const lever = new Group();
  const pallets = [PALLET_ANGLE, -PALLET_ANGLE];
  for (const a of pallets) {
    const u = ORBIT + PALLET_RADIUS * Math.cos(Math.PI - a) - LEVER_X;
    const v = PALLET_RADIUS * Math.sin(Math.PI - a);
    lever.add(bar(Math.hypot(u, v), 0.006, 0.007, brass, u / 2, 0, v / 2, Math.atan2(v, u)));
    lever.add(bar(0.01, 0.008, 0.008, steel, u, 0, v));
  }
  const hornLength = LEVER_X - BALANCE_X - PIN_RADIUS - 0.01;
  lever.add(bar(hornLength, 0.006, 0.007, brass, -hornLength / 2, 0, 0));
  for (const side of [1, -1]) lever.add(bar(0.022, 0.006, 0.004, brass, -hornLength - 0.001, 0, side * 0.0085));
  lever.add(column(0.007, -0.015, 0.015, steel, 0, 0));
  place(lever, LEVER_X, Y_LEVER, 0);
  cageFrame.add(lever);

  // The balance wheel and its roller carry the pin that talks to the lever.
  const balance = new Group();
  const rim = new Mesh(new TorusGeometry(0.09, 0.007, 8, 64), brass);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = Y_BALANCE - Y_LEVER;
  const balanceStaff = column(0.004, -0.01, Y_BALANCE - Y_LEVER + 0.03, steel, 0, 0);
  const roller = flatDisc(0.022, 0.006, steel, 0, 0, 0);
  const pin = column(0.004, -0.008, 0.008, steel, PIN_RADIUS, 0);
  balance.add(rim, balanceStaff, roller, pin, bar(PIN_RADIUS, 0.005, 0.006, steel, PIN_RADIUS / 2, 0, 0));
  for (const a of [0, Math.PI / 2]) balance.add(bar(0.18, 0.008, 0.01, brass, 0, Y_BALANCE - Y_LEVER, 0, a));
  place(balance, BALANCE_X, Y_LEVER, 0);
  cageFrame.add(balance);

  // The hairspring breathes with the balance.
  const hairspring = new Group();
  hairspring.add(new Mesh(hairspringGeometry(), steel));
  place(hairspring, BALANCE_X, Y_SPRING, 0);
  cageFrame.add(hairspring);

  ctx.part("mainplate", base);
  ctx.part("mainplate", mainplate);
  ctx.part("case", caseGroup);
  ctx.part("goingTrain", third);
  ctx.part("goingTrain", cageGear);
  ctx.part("cage", cage);
  ctx.part("fixedWheel", fixedWheel);
  ctx.part("escapeWheel", escape);
  ctx.part("lever", lever);
  ctx.part("balance", balance);
  ctx.part("hairspring", hairspring);

  let beats = model.beats;
  let turns = model.cageTurns;

  function sync(): void {
    const cageAngle = model.cageAngle;
    cageFrame.rotation.y = cageAngle;
    thirdGear.setAngle(meshedAngle(CAGE_GEAR_TEETH, THIRD_TEETH, cageAngle, Math.PI));
    escape.rotation.y = model.escapeAngle + meshedAngle(FIXED_TEETH, PINION_TEETH, 0, 0);
    lever.rotation.y = -model.forkAngle;
    balance.rotation.y = model.balanceAngle;
    hairspring.scale.set(1 + (0.12 * model.balanceAngle) / 5, 1, 1 + (0.12 * model.balanceAngle) / 5);
    if (model.beats > beats) ctx.audio.impulse(lever, { preset: "tick", pitch: model.beats % 2 === 0 ? 1.12 : 0.92, gain: 0.5 });
    if (model.cageTurns > turns) ctx.audio.impulse(cage, { preset: "bell", gain: 0.6 });
    beats = model.beats;
    turns = model.cageTurns;
  }

  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      caseGroup.visible = !on;
    },
  };
}
