import { BoxGeometry, CylinderGeometry, Group, Mesh, SphereGeometry } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { RAM_TRAVEL } from "./model";
import type { PressModel } from "./model";

/** Pistons are drawn with four times their true radius so the area ratio is easy to see. */
const DRAW_SCALE = 4;
const SMALL_X = -0.6;
const LARGE_X = 0.3;
const CYLINDER_BOTTOM = 0.1;
const CYLINDER_TOP = 0.7;
const HEAD = 0.1;
const PIVOT = { x: -0.85, y: 1.3 };
const HANDLE_LENGTH = 0.55;
const ROD_LENGTH = 0.68;

export function createView(ctx: ViewContext, model: PressModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();
  const unit = new CylinderGeometry(1, 1, 1, 32);
  const box = new BoxGeometry(1, 1, 1);
  const add = <T extends Mesh | Group>(object: T, x: number, y: number, parent: Group = root): T => {
    object.position.set(x, y, 0);
    parent.add(object);
    return object;
  };
  const cylinder = (material: "brass" | "steel" | "wood" | "glass"): Mesh => new Mesh(unit, materials.get(material));
  const block = (material: "brass" | "steel" | "wood", w: number, h: number, d: number): Mesh => {
    const mesh = new Mesh(box, materials.get(material));
    mesh.scale.set(w, h, d);
    return mesh;
  };

  // Frame: base, two posts and a crossbeam.
  add(block("wood", 1.7, 0.1, 0.6), 0, 0.05);
  add(block("wood", 0.08, 1.6, 0.08), -0.15, 0.9);
  add(block("wood", 0.08, 1.6, 0.08), 0.75, 0.9);
  add(block("wood", 0.98, 0.1, 0.1), 0.3, 1.7);

  // Small cylinder and plunger.
  const smallCasing = add(cylinder("glass"), SMALL_X, (CYLINDER_BOTTOM + CYLINDER_TOP) / 2);
  const smallFluid = add(cylinder("brass"), SMALL_X, CYLINDER_BOTTOM);
  const smallPiston = new Group();
  const smallHead = add(cylinder("steel"), 0, 0, smallPiston);
  smallHead.scale.y = HEAD;
  const rod = add(cylinder("steel"), 0, ROD_LENGTH / 2, smallPiston);
  rod.scale.set(0.025, ROD_LENGTH, 0.025);
  add(smallPiston, SMALL_X, 0);

  // Handle: a lever on the left post's pivot, joined to the plunger rod.
  const handle = new Group();
  const bar = add(block("wood", 1, 0.06, 0.08), 0, 0, handle);
  const grip = add(cylinder("brass"), 0, 0, handle);
  grip.scale.set(0.045, 0.2, 0.045);
  grip.rotation.x = Math.PI / 2;
  add(handle, PIVOT.x, PIVOT.y);

  // Pipe and check valve between the cylinders.
  const pipeLength = LARGE_X - SMALL_X;
  const pipe = add(cylinder("steel"), (SMALL_X + LARGE_X) / 2, 0.14);
  pipe.scale.set(0.035, pipeLength, 0.035);
  pipe.rotation.z = Math.PI / 2;
  const checkValve = add(new Mesh(new SphereGeometry(0.07, 16, 12), materials.get("brass")), -0.2, 0.14);

  // Large cylinder, ram and platen.
  const largeCasing = add(cylinder("glass"), LARGE_X, (CYLINDER_BOTTOM + CYLINDER_TOP) / 2);
  const largeFluid = add(cylinder("brass"), LARGE_X, CYLINDER_BOTTOM);
  const largeRam = new Group();
  const ramHead = add(cylinder("steel"), 0, 0, largeRam);
  ramHead.scale.y = HEAD;
  const ramRod = add(cylinder("steel"), 0, 0.3, largeRam);
  ramRod.scale.set(0.08, 0.6, 0.08);
  add(largeRam, LARGE_X, 0);
  const platen = add(block("steel", 0.8, 0.06, 0.4), LARGE_X, 0);
  const load = add(block("brass", 0.3, 0.3, 0.3), LARGE_X, 0);
  const casing = new Group();
  casing.add(smallCasing, largeCasing);
  root.add(casing);
  const fluid = new Group();
  fluid.add(smallFluid, largeFluid);
  fluid.visible = false;
  root.add(fluid);

  ctx.part("smallPiston", smallPiston);
  ctx.part("handle", handle);
  ctx.part("pipe", pipe);
  ctx.part("checkValve", checkValve);
  ctx.part("casing", casing);
  ctx.part("largeRam", largeRam);
  ctx.part("platen", platen);
  ctx.part("load", load);
  ctx.part("fluid", fluid);

  const fluidBottom = CYLINDER_BOTTOM + 0.01;
  let lastStrokes = model.strokes;
  let wasReleasing = model.releasing;
  let lastTop = false;

  return {
    root,
    sync() {
      const rs = model.smallRadius * DRAW_SCALE;
      const rl = model.largeRadius * DRAW_SCALE;
      smallCasing.scale.set(rs * 1.08, CYLINDER_TOP - CYLINDER_BOTTOM, rs * 1.08);
      largeCasing.scale.set(rl * 1.08, CYLINDER_TOP - CYLINDER_BOTTOM, rl * 1.08);
      smallHead.scale.set(rs, HEAD, rs);
      ramHead.scale.set(rl, HEAD, rl);
      platen.scale.x = Math.max(0.5, rl * 2 + 0.1);

      const headY = CYLINDER_TOP - 0.1 - model.smallDepth;
      smallPiston.position.y = headY;
      // The plunger rod's top end drives the handle, which turns about its pivot.
      const rodTop = headY + ROD_LENGTH;
      const angle = Math.atan2(rodTop - PIVOT.y, SMALL_X - PIVOT.x);
      handle.rotation.z = angle;
      bar.scale.x = HANDLE_LENGTH;
      bar.position.x = HANDLE_LENGTH / 2;
      grip.position.x = HANDLE_LENGTH;

      const ramY = CYLINDER_BOTTOM + 0.05 + model.platenHeight;
      largeRam.position.y = ramY;
      platen.position.y = 0.78 + model.platenHeight;
      const loadSize = 0.12 + 0.18 * Math.cbrt(model.loadMass / 2000);
      load.scale.set(loadSize, loadSize, loadSize);
      load.position.y = platen.position.y + 0.03 + loadSize / 2;
      load.visible = model.loadMass > 0;

      const smallColumn = headY - HEAD / 2 - fluidBottom;
      smallFluid.position.y = fluidBottom + smallColumn / 2;
      smallFluid.scale.set(rs * 0.98, Math.max(0.001, smallColumn), rs * 0.98);
      const largeColumn = ramY - HEAD / 2 - fluidBottom;
      largeFluid.position.y = fluidBottom + largeColumn / 2;
      largeFluid.scale.set(rl * 0.98, Math.max(0.001, largeColumn), rl * 0.98);

      if (!ctx.state.playing) {
        lastStrokes = model.strokes;
        wasReleasing = model.releasing;
        return;
      }
      if (model.strokes !== lastStrokes) {
        lastStrokes = model.strokes;
        ctx.audio.impulse(checkValve, { preset: "tick", pitch: 1 + model.platenHeight / RAM_TRAVEL, gain: 0.8 });
      }
      const top = model.platenHeight >= RAM_TRAVEL;
      if (top && !lastTop) ctx.audio.impulse(platen, { preset: "clank" });
      lastTop = top;
      if (wasReleasing && !model.releasing) ctx.audio.impulse(platen, { preset: "clank", pitch: 0.7 });
      wasReleasing = model.releasing;
    },
    setCutaway(on) {
      casing.visible = !on;
      fluid.visible = on;
    },
  };
}
