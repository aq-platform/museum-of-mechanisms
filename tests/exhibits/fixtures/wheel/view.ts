import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, Mesh } from "three";
import type { ExhibitView, ViewContext } from "../../../../src/exhibits/types";
import type { WheelModel } from "./model";

export function createView(ctx: ViewContext, model: WheelModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  const wheel = new Mesh(new CylinderGeometry(0.5, 0.5, 0.1, 24), materials.get("brass"));
  wheel.rotation.x = Math.PI / 2;
  const spin = new Group();
  spin.add(wheel);
  const spoke = new Mesh(new BoxGeometry(0.9, 0.06, 0.06), materials.get("wood"));
  spin.add(spoke);
  const axle = new Mesh(new CylinderGeometry(0.05, 0.05, 0.5, 12), materials.get("steel"));
  axle.rotation.x = Math.PI / 2;
  const pointer = new Mesh(new ConeGeometry(0.06, 0.2, 8), materials.get("steel"));
  pointer.position.set(0, 0.62, 0);
  const casing = new Mesh(new CylinderGeometry(0.7, 0.7, 0.4, 24), materials.get("glass"));
  casing.rotation.x = Math.PI / 2;
  const innerGear = new Mesh(new CylinderGeometry(0.25, 0.25, 0.08, 16), materials.get("brass"));
  innerGear.rotation.x = Math.PI / 2;
  innerGear.position.z = -0.15;
  innerGear.visible = false;

  const hub = new Group();
  hub.position.y = 0.9;
  hub.add(spin, axle, pointer, casing, innerGear);
  root.add(hub);

  ctx.part("wheel", wheel);
  ctx.part("spoke", spoke);
  ctx.part("axle", axle);
  ctx.part("pointer", pointer);
  ctx.part("casing", casing);
  ctx.part("innerGear", innerGear);

  let lastTooth = model.teethPassed;
  return {
    root,
    sync() {
      spin.rotation.z = -model.angle;
      const tooth = model.teethPassed;
      if (tooth !== lastTooth) {
        lastTooth = tooth;
        ctx.audio.impulse(wheel, { preset: "tick" });
      }
    },
    setCutaway(on) {
      casing.visible = !on;
      innerGear.visible = on;
    },
  };
}
