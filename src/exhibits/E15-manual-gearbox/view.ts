import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector3 } from "three";
import type { Material } from "three";
import { Gear } from "../../lib/parts/gear";
import { createRod, createShaft } from "../../lib/parts/rods";
import type { ExhibitView, ViewContext } from "../types";
import { AXIS_DISTANCE, COUNTER_DRIVEN_TEETH, GEARS, IDLER_TEETH, INPUT_TEETH, MODULE, counterAngle, freeGearAngle, idlerAngle, idlerPosition } from "./model";
import type { GearDef, GearboxModel } from "./model";

const MAIN_Y = 0.92;
const COUNTER_Y = MAIN_Y - AXIS_DISTANCE;
const GEAR_THICKNESS = 0.05;
const INPUT_Z = -0.66;
/** Axial place of each free gear and of each synchro hub. */
const GEAR_Z: Readonly<Record<string, number>> = { "1": -0.5, "2": -0.26, "3": -0.12, "4": 0.12, "5": 0.28, R: 0.52 };
const HUB_Z = [-0.38, 0, 0.4] as const;
/** Distance a sleeve moves from its hub when the dog teeth are fully in. */
const STROKE = 0.05;
const SLEEVE_RADIUS = 0.085;
const CONE_RADIUS = 0.07;
const HOUSING_HALF_WIDTH = 0.44;
const HOUSING_HALF_DEPTH = 0.82;
const HOUSING_BOTTOM = 0.08;
const HOUSING_TOP = 1.38;
const RAIL_Y = 1.22;
const RAIL_X = [-0.12, 0, 0.12] as const;
const PIVOT_Y = 1.4;
const STICK = 0.3;

function ring(outer: number, inner: number, length: number, material: Material): Mesh {
  const shape = new Shape();
  shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
  const hole = new Shape();
  hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geometry = new ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, curveSegments: 28 });
  geometry.translate(0, 0, -length / 2);
  return new Mesh(geometry, material);
}

function box(w: number, h: number, d: number, material: Material, x: number, y: number, z: number): Mesh {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  return mesh;
}

interface Synchro {
  readonly group: Group;
  readonly sleeve: Mesh;
}

export function createView(ctx: ViewContext, model: GearboxModel): ExhibitView {
  const { materials } = ctx;
  const brass = materials.get("brass");
  const steel = materials.get("steel");
  const wood = materials.get("wood");
  const root = new Group();
  const spec = (teeth: number): { teeth: number; module: number } => ({ teeth, module: MODULE });

  // Base: a slab with a thin upright at each end that carries the shafts.
  const baseplate = new Group();
  baseplate.add(box(1.0, HOUSING_BOTTOM, 1.7, wood, 0, HOUSING_BOTTOM / 2, 0));
  for (const z of [-0.76, 0.76]) baseplate.add(box(0.16, MAIN_Y + 0.05 - HOUSING_BOTTOM, 0.04, wood, 0, (HOUSING_BOTTOM + MAIN_Y + 0.05) / 2, z));

  // Input shaft with the input gear, turning on the main axis.
  const inputShaft = new Group();
  inputShaft.position.set(0, MAIN_Y, 0);
  const inputRod = createShaft(0.3, 0.04, steel);
  inputRod.position.z = -0.68;
  inputShaft.add(inputRod);
  const inputGear = new Gear(spec(INPUT_TEETH), brass, { thickness: GEAR_THICKNESS });
  inputGear.mesh.position.z = INPUT_Z;
  inputShaft.add(inputGear.mesh);

  // Countershaft: one fixed gear for the input pair and one for each of the six gears.
  const countershaft = new Group();
  countershaft.position.set(0, COUNTER_Y, 0);
  const counterRod = createShaft(1.56, 0.035, steel);
  countershaft.add(counterRod);
  const counterGear = (teeth: number, z: number): void => {
    const gear = new Gear(spec(teeth), brass, { thickness: GEAR_THICKNESS });
    gear.mesh.position.z = z;
    countershaft.add(gear.mesh);
  };
  counterGear(COUNTER_DRIVEN_TEETH, INPUT_Z);
  for (const g of GEARS) counterGear(g.counterTeeth, GEAR_Z[g.id] as number);

  // Output shaft, and the three synchro hubs with their sleeves that turn with it.
  const outputShaft = new Group();
  outputShaft.position.set(0, MAIN_Y, 0);
  const outputRod = createShaft(1.4, 0.04, steel);
  outputRod.position.z = 0.1;
  outputShaft.add(outputRod);
  const synchros: Synchro[] = HUB_Z.map((z) => {
    const group = new Group();
    group.position.set(0, MAIN_Y, z);
    const hub = new Mesh(new CylinderGeometry(0.065, 0.065, 0.05, 24), steel);
    hub.rotation.x = Math.PI / 2;
    const sleeve = ring(SLEEVE_RADIUS, CONE_RADIUS, 0.06, brass);
    group.add(hub, sleeve);
    return { group, sleeve };
  });

  // The six free gears, each with the cone that the sleeve's friction ring rubs on.
  const freeGears = GEARS.map((g) => {
    const gear = new Gear(spec(g.mainTeeth), brass, { thickness: GEAR_THICKNESS, bore: 0.05 });
    gear.mesh.position.set(0, MAIN_Y, GEAR_Z[g.id] as number);
    const cone = new Mesh(new CylinderGeometry(CONE_RADIUS - 0.012, CONE_RADIUS, 0.04, 24), steel);
    cone.rotation.x = (-g.side * Math.PI) / 2;
    cone.position.z = -g.side * (GEAR_THICKNESS / 2 + 0.02);
    gear.mesh.add(cone);
    return gear;
  });

  // Reverse idler on its own pin, in the plane of the reverse pair.
  const idler = new Gear(spec(IDLER_TEETH), brass, { thickness: GEAR_THICKNESS, bore: 0.02 });
  const idlerAt = idlerPosition();
  const reverseIdler = new Group();
  reverseIdler.position.set(idlerAt.x, COUNTER_Y + idlerAt.y, GEAR_Z.R as number);
  reverseIdler.add(idler.mesh, createShaft(0.1, 0.018, steel));
  const idlerStem = createRod(new Vector3(idlerAt.x, HOUSING_BOTTOM, GEAR_Z.R as number - 0.04), new Vector3(idlerAt.x, COUNTER_Y + idlerAt.y, GEAR_Z.R as number - 0.04), 0.015, steel);

  // Shifter: three rails with forks that ride in grooves round the sleeves, and the lever that drives them.
  const shifter = new Group();
  const rails = HUB_Z.map((hubZ, k) => {
    const rail = new Group();
    rail.position.set(RAIL_X[k] as number, RAIL_Y, hubZ);
    const x = RAIL_X[k] as number;
    rail.add(createShaft(0.32, 0.012, steel));
    rail.add(box(Math.abs(x) + 0.02, 0.016, 0.016, steel, -x / 2, 0, 0));
    rail.add(box(0.02, RAIL_Y - MAIN_Y - SLEEVE_RADIUS + 0.01, 0.016, steel, -x, -(RAIL_Y - MAIN_Y - SLEEVE_RADIUS) / 2, 0));
    const collar = new Mesh(new TorusGeometry(SLEEVE_RADIUS + 0.01, 0.008, 6, 28), steel);
    collar.position.set(-x, MAIN_Y - RAIL_Y, 0);
    rail.add(collar);
    shifter.add(rail);
    return rail;
  });
  const lever = new Group();
  lever.position.set(0, PIVOT_Y, 0);
  const stick = new Mesh(new CylinderGeometry(0.012, 0.012, STICK, 12), steel);
  stick.position.y = STICK / 2;
  const knob = new Mesh(new SphereGeometry(0.035, 16, 12), brass);
  knob.position.y = STICK;
  const ball = new Mesh(new SphereGeometry(0.04, 16, 12), steel);
  lever.add(stick, knob, ball);
  shifter.add(lever);
  // The H gate on the lid: a bar for each pair of gears and the crossbar between them.
  for (const x of RAIL_X) shifter.add(box(0.012, 0.004, 0.26, steel, x, HOUSING_TOP + 0.004, 0));
  shifter.add(box(0.26, 0.004, 0.012, steel, 0, HOUSING_TOP + 0.004, 0));

  // Casing: four posts, the top and bottom frame, a lid over the shifter rails and low walls at the sides.
  const casing = new Group();
  const height = HOUSING_TOP - HOUSING_BOTTOM;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) casing.add(box(0.03, height, 0.03, steel, sx * HOUSING_HALF_WIDTH, HOUSING_BOTTOM + height / 2, sz * HOUSING_HALF_DEPTH));
    casing.add(box(0.03, 0.03, 2 * HOUSING_HALF_DEPTH, steel, sx * HOUSING_HALF_WIDTH, HOUSING_BOTTOM + 0.015, 0));
    casing.add(box(0.03, 0.03, 2 * HOUSING_HALF_DEPTH, steel, sx * HOUSING_HALF_WIDTH, HOUSING_TOP - 0.015, 0));
    casing.add(box(0.02, 0.42, 2 * HOUSING_HALF_DEPTH - 0.06, wood, sx * HOUSING_HALF_WIDTH, HOUSING_BOTTOM + 0.21, 0));
  }
  for (const sz of [-1, 1]) {
    casing.add(box(2 * HOUSING_HALF_WIDTH, 0.03, 0.03, steel, 0, HOUSING_TOP - 0.015, sz * HOUSING_HALF_DEPTH));
    casing.add(box(2 * HOUSING_HALF_WIDTH, 0.03, 0.03, steel, 0, HOUSING_BOTTOM + 0.015, sz * HOUSING_HALF_DEPTH));
  }
  casing.add(box(2 * HOUSING_HALF_WIDTH, 0.02, 2 * HOUSING_HALF_DEPTH, wood, 0, HOUSING_TOP - 0.01, 0));

  root.add(baseplate, inputShaft, countershaft, outputShaft, ...synchros.map((syn) => syn.group), ...freeGears.map((g) => g.mesh), reverseIdler, idlerStem, shifter, casing);

  ctx.part("baseplate", baseplate);
  ctx.part("inputShaft", inputShaft);
  ctx.part("countershaft", countershaft);
  ctx.part("outputShaft", outputShaft);
  const partNames: Record<string, string> = { "1": "firstGear", "2": "secondGear", "3": "thirdGear", "4": "fourthGear", "5": "fifthGear", R: "reverseGear" };
  GEARS.forEach((g, i) => ctx.part(partNames[g.id] as string, (freeGears[i] as Gear).mesh));
  ctx.part("reverseIdler", reverseIdler);
  ctx.part("synchro12", (synchros[0] as Synchro).group);
  ctx.part("synchro34", (synchros[1] as Synchro).group);
  ctx.part("synchro5R", (synchros[2] as Synchro).group);
  ctx.part("shifter", shifter);
  ctx.part("casing", casing);

  const hum = ctx.audio.loop(inputShaft, { preset: "whir", rate: 1, gain: 0 });
  let seenEngagements = model.engagements;
  let seenReleases = model.releases;
  let seenContacts = model.contacts;
  let seenTurns = Math.floor(counterAngle(model.inputAngle) / (2 * Math.PI));
  let knobX = 0;
  let knobZ = 0;
  let column = 0;
  const direction = new Vector3();
  const up = new Vector3(0, 1, 0);
  const tilt = new Quaternion();

  const gearPitch = (g: GearDef | null): number => (g === null ? 1 : 0.7 + 0.1 * (g.id === "R" ? 0 : Number(g.id)));

  function sync(): void {
    const inputAngle = model.inputAngle;
    const counter = counterAngle(inputAngle);
    inputShaft.rotation.z = inputAngle;
    countershaft.rotation.z = counter;
    outputShaft.rotation.z = model.outputAngle;
    for (const syn of synchros) syn.group.rotation.z = model.outputAngle;
    GEARS.forEach((g, i) => (freeGears[i] as Gear).setAngle(freeGearAngle(g, counter)));
    idler.setAngle(idlerAngle(counter));

    const s = model.sleeves;
    synchros.forEach((syn, k) => {
      syn.sleeve.position.z = (s[k] as number) * STROKE;
      (rails[k] as Group).position.z = (HUB_Z[k] as number) + (s[k] as number) * STROKE;
    });

    // The lever follows whichever sleeve is moving, or sits in the gate of the gear that was asked for.
    let moving = -1;
    for (let k = 0; k < 3; k++) if (Math.abs(s[k] as number) > 1e-9 && (moving < 0 || Math.abs(s[k] as number) > Math.abs(s[moving] as number))) moving = k;
    if (moving >= 0) column = moving;
    else if (model.selected !== "N") column = GEARS.find((g) => g.id === model.selected)?.sleeve ?? column;
    const push = moving >= 0 ? (s[moving] as number) * 0.12 : 0;
    knobX += ((RAIL_X[column] as number) - knobX) * 0.3;
    knobZ += (push - knobZ) * 0.5;
    direction.set(knobX, STICK, knobZ).normalize();
    tilt.setFromUnitVectors(up, direction);
    lever.quaternion.copy(tilt);

    if (Math.floor(counter / (2 * Math.PI)) !== seenTurns) {
      seenTurns = Math.floor(counter / (2 * Math.PI));
      ctx.audio.impulse(countershaft, { preset: "tick", pitch: 0.9 + 0.05 * (seenTurns % 3), gain: 0.25 });
    }
    if (model.contacts !== seenContacts) {
      seenContacts = model.contacts;
      ctx.audio.impulse((synchros[column] as Synchro).sleeve, { preset: "tick", pitch: 1.6, gain: 0.5 });
    }
    if (model.engagements !== seenEngagements) {
      seenEngagements = model.engagements;
      ctx.audio.impulse((synchros[column] as Synchro).sleeve, { preset: "clank", pitch: gearPitch(model.gear), gain: 0.7 });
    }
    if (model.releases !== seenReleases) {
      seenReleases = model.releases;
      ctx.audio.impulse((synchros[column] as Synchro).sleeve, { preset: "tick", pitch: 0.8, gain: 0.4 });
    }
    const speed = Math.abs(model.inputSpeed);
    hum.update({ rate: Math.min(3, Math.max(0.3, (speed / 12) * ctx.state.speed)), gain: ctx.state.playing ? 0.1 : 0 });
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
