import { BoxGeometry, CylinderGeometry, Group, Mesh, TorusGeometry } from "three";
import type { Material } from "three";
import { gearGeometry } from "../../lib/parts/gear";
import type { ExhibitView, ViewContext } from "../types";
import { dimensionsOf, distanceBetween, GEARS, MODULE } from "./model";
import type { GearId, SpurTrainModel } from "./model";

const AXIS_HEIGHT = 0.58;
const FACE = MODULE * 5;
const BORE = 0.014;
const SHAFT_RADIUS = 0.012;
/** The gears of the first mesh sit on this layer, those of the second on the other. */
const LAYER_Z = { a: -0.04, b: -0.04, c: 0.04, d: 0.04 } as const;
const SHAFT_FROM = -0.18;
const SHAFT_TO = 0.1;

interface GearView {
  readonly group: Group;
  readonly mesh: Mesh;
  readonly ring: Mesh;
  readonly mark: Mesh;
}

export function createView(ctx: ViewContext, model: SpurTrainModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();
  const steel = materials.get("steel");
  const brass = materials.get("brass");

  const makeGear = (id: GearId, material: Material): GearView => {
    const group = new Group();
    const mesh = new Mesh(gearGeometry({ teeth: model.teeth[id], module: MODULE }, { thickness: FACE, bore: BORE }), material);
    const mark = new Mesh(new CylinderGeometry(0.008, 0.008, 0.006, 12), id === "a" || id === "c" ? brass : steel);
    mark.rotation.x = Math.PI / 2;
    mesh.add(mark);
    // The pitch circle: a thin ring that only shows in the cutaway.
    const ring = new Mesh(new TorusGeometry(1, 0.0015, 6, 96), brass);
    ring.position.z = FACE / 2 + 0.004;
    ring.visible = false;
    group.add(mesh, ring);
    group.position.z = LAYER_Z[id];
    return { group, mesh, ring, mark };
  };

  const gears: Record<GearId, GearView> = {
    a: makeGear("a", steel),
    b: makeGear("b", brass),
    c: makeGear("c", steel),
    d: makeGear("d", brass),
  };

  const shaft = (): Mesh => {
    const mesh = new Mesh(new CylinderGeometry(SHAFT_RADIUS, SHAFT_RADIUS, SHAFT_TO - SHAFT_FROM, 16), steel);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.z = (SHAFT_FROM + SHAFT_TO) / 2;
    return mesh;
  };
  const inputShaft = shaft();
  const countershaft = shaft();
  const outputShaft = shaft();

  const base = new Mesh(new BoxGeometry(1.7, 0.08, 0.5), materials.get("wood"));
  base.position.set(0, 0.04, 0);
  const backplate = new Mesh(new BoxGeometry(1.7, 1, 0.04), materials.get("wood"));
  backplate.position.set(0, 0.58, -0.2);
  const frame = new Group();
  frame.add(base, backplate);

  const machine = new Group();
  machine.position.y = AXIS_HEIGHT;
  const rings = new Group();
  for (const g of GEARS) rings.add(gears[g].ring);
  machine.add(inputShaft, countershaft, outputShaft, gears.a.group, gears.b.group, gears.c.group, gears.d.group);

  const casing = new Mesh(new BoxGeometry(1.64, 0.66, 0.3), materials.get("glass"));
  casing.position.set(0, AXIS_HEIGHT, -0.01);

  root.add(frame, machine, casing);

  ctx.part("inputGear", gears.a.mesh);
  ctx.part("middleGear", gears.b.mesh);
  ctx.part("middlePinion", gears.c.mesh);
  ctx.part("outputGear", gears.d.mesh);
  ctx.part("countershaft", countershaft);
  ctx.part("frame", frame);
  ctx.part("casing", casing);
  ctx.part("pitchCircles", rings);

  /** Re-cuts the gear geometry and re-spaces the shafts when a tooth count changes. */
  let shownTeeth = "";
  const refit = (): void => {
    const t = model.teeth;
    const key = `${t.a}.${t.b}.${t.c}.${t.d}`;
    if (key === shownTeeth) return;
    shownTeeth = key;
    for (const g of GEARS) {
      const view = gears[g];
      view.mesh.geometry.dispose();
      view.mesh.geometry = gearGeometry({ teeth: t[g], module: MODULE }, { thickness: FACE, bore: BORE });
      const pitch = dimensionsOf(t[g]).pitchRadius;
      view.ring.scale.set(pitch, pitch, 1);
      view.mark.position.set(pitch * 0.55, 0, FACE / 2 + 0.002);
    }
    const dAB = distanceBetween(t.a, t.b);
    const dCD = distanceBetween(t.c, t.d);
    const left = -dimensionsOf(t.a).tipRadius;
    const right = dAB + dCD + dimensionsOf(t.d).tipRadius;
    const xA = -(left + right) / 2;
    const xB = xA + dAB;
    const xD = xB + dCD;
    gears.a.group.position.x = xA;
    gears.b.group.position.x = xB;
    gears.c.group.position.x = xB;
    gears.d.group.position.x = xD;
    inputShaft.position.x = xA;
    countershaft.position.x = xB;
    outputShaft.position.x = xD;
  };

  const whir = ctx.audio.loop(gears.a.mesh, { preset: "whir", rate: 0, gain: 0 });
  /** Teeth that have passed the contact point of each mesh, so a tick sounds once per tooth. */
  const passed = (): { first: number; second: number } => ({
    first: Math.floor((model.angles.a * model.teeth.a) / (2 * Math.PI)),
    second: Math.floor((model.angles.c * model.teeth.c) / (2 * Math.PI)),
  });
  let last = passed();

  const sync = (): void => {
    refit();
    for (const g of GEARS) gears[g].mesh.rotation.z = model.angles[g];
    const now = passed();
    if (ctx.state.playing) {
      if (now.first !== last.first) ctx.audio.impulse(gears.a.mesh, { preset: "tick", pitch: 0.8 + model.teeth.a / 40, gain: 0.35 });
      if (now.second !== last.second) ctx.audio.impulse(gears.d.mesh, { preset: "tick", pitch: 0.5 + model.teeth.c / 40, gain: 0.35 });
    }
    last = now;
    whir.update({ rate: ctx.state.playing ? (model.inputSpeed * ctx.state.speed) / 4 : 0, gain: ctx.state.playing ? 0.1 : 0 });
  };
  sync();

  return {
    root,
    sync,
    setCutaway(on) {
      casing.visible = !on;
      for (const g of GEARS) gears[g].ring.visible = on;
    },
  };
}
