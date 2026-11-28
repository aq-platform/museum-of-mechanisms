import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Shape, SphereGeometry } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { PITCH, TEETH } from "./model";
import type { EscapementModel, Pallet } from "./model";

const WHEEL_RADIUS = 0.3;
const ROOT_RADIUS = 0.25;
const WHEEL_CENTRE = { x: -0.4, y: 0.6 };
const PIVOT = { x: 0.35, y: 1.75 };
const ROD = 0.9;
/** Direction (from the wheel centre) of the tooth each pallet holds. */
const ENTRY_AT = (108 * Math.PI) / 180;
const EXIT_AT = ENTRY_AT - 1.5 * PITCH;
/** The visible lift is exaggerated so a visitor can see the pallet clear the tooth. */
const LIFT_SHOWN = 6;
const ARM = 0.2;

function toothedWheel(): ExtrudeGeometry {
  const shape = new Shape();
  for (let j = 0; j < TEETH; j++) {
    const tip = ENTRY_AT + j * PITCH;
    const root = tip - 0.12 * PITCH;
    const [rx, ry] = [ROOT_RADIUS * Math.cos(root), ROOT_RADIUS * Math.sin(root)];
    const [tx, ty] = [WHEEL_RADIUS * Math.cos(tip), WHEEL_RADIUS * Math.sin(tip)];
    if (j === 0) shape.moveTo(rx, ry);
    else shape.lineTo(rx, ry);
    shape.lineTo(tx, ty);
  }
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false });
  geometry.translate(0, 0, -0.025);
  return geometry;
}

export function createView(ctx: ViewContext, model: EscapementModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  const backplate = new Mesh(new BoxGeometry(1.5, 1.85, 0.04), materials.get("wood"));
  backplate.position.set(0, 0.95, -0.2);

  const wheelGroup = new Group();
  wheelGroup.position.set(WHEEL_CENTRE.x, WHEEL_CENTRE.y, 0);
  const wheel = new Mesh(toothedWheel(), materials.get("brass"));
  wheelGroup.add(wheel);

  const barrel = new Mesh(new CylinderGeometry(0.17, 0.17, 0.12, 20), materials.get("steel"));
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(WHEEL_CENTRE.x, WHEEL_CENTRE.y, -0.12);
  barrel.visible = false;

  function palletArm(at: number, side: 1 | -1): { group: Group; arm: Mesh } {
    const tipX = WHEEL_CENTRE.x + WHEEL_RADIUS * Math.cos(at);
    const tipY = WHEEL_CENTRE.y + WHEEL_RADIUS * Math.sin(at);
    const away = at + side * 1.0;
    const group = new Group();
    group.position.set(tipX + ARM * Math.cos(away), tipY + ARM * Math.sin(away), 0.02);
    const arm = new Mesh(new BoxGeometry(ARM, 0.03, 0.045), materials.get("steel"));
    arm.position.set(-(ARM / 2) * Math.cos(away), -(ARM / 2) * Math.sin(away), 0);
    arm.rotation.z = away;
    group.add(arm);
    return { group, arm };
  }
  const entry = palletArm(ENTRY_AT, 1);
  const exit = palletArm(EXIT_AT, -1);

  const pendulumGroup = new Group();
  pendulumGroup.position.set(PIVOT.x, PIVOT.y, 0.08);
  const rod = new Mesh(new BoxGeometry(0.025, ROD, 0.02), materials.get("steel"));
  rod.position.y = -ROD / 2;
  const bob = new Mesh(new SphereGeometry(0.07, 20, 14), materials.get("brass"));
  bob.position.y = -ROD;
  pendulumGroup.add(rod, bob);

  const casing = new Mesh(new BoxGeometry(1.6, 1.9, 0.5), materials.get("glass"));
  casing.position.set(0, 0.95, 0.03);

  root.add(backplate, wheelGroup, barrel, entry.group, exit.group, pendulumGroup, casing);

  ctx.part("escapeWheel", wheel);
  ctx.part("entryPallet", entry.arm);
  ctx.part("exitPallet", exit.arm);
  ctx.part("pendulum", rod);
  ctx.part("bob", bob);
  ctx.part("backplate", backplate);
  ctx.part("barrel", barrel);
  ctx.part("case", casing);

  const lastCaught: Record<Pallet, number> = { entry: model.engagements("entry"), exit: model.engagements("exit") };
  const arms: ReadonlyArray<readonly [Pallet, Group, 1 | -1]> = [
    ["entry", entry.group, 1],
    ["exit", exit.group, -1],
  ];
  return {
    root,
    sync() {
      wheelGroup.rotation.z = -model.wheelAngle;
      pendulumGroup.rotation.z = model.pendulumAngle;
      for (const [pallet, group, side] of arms) {
        group.rotation.z = -side * Math.min(0.6, model.lift(pallet) * LIFT_SHOWN);
        const n = model.engagements(pallet);
        if (n !== lastCaught[pallet]) {
          lastCaught[pallet] = n;
          ctx.audio.impulse(group, { preset: "tick", pitch: pallet === "entry" ? 1 : 0.8 });
        }
      }
    },
    setCutaway(on) {
      casing.visible = !on;
      barrel.visible = on;
    },
  };
}

