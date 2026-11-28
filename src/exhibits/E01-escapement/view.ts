import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Shape } from "three";
import type { ExhibitView, ViewContext } from "../types";
import type { EscapementModel } from "./model";
import { TEETH, TOOTH_PITCH } from "./model";

const PIVOT_Y = 1.56;
const WHEEL_Y = 1.3;
const WHEEL_RADIUS = 0.17;
const PALLET_ANGLE = (40 * Math.PI) / 180;

/** A ratchet-toothed escape wheel in the xy plane. */
function wheelShape(): Shape {
  const inner = WHEEL_RADIUS * 0.82;
  const shape = new Shape();
  for (let i = 0; i < TEETH; i++) {
    const a = i * TOOTH_PITCH;
    const pts: [number, number][] = [
      [inner, a],
      [WHEEL_RADIUS, a + TOOTH_PITCH * 0.25],
    ];
    for (const [r, t] of pts) {
      const x = r * Math.cos(t);
      const y = r * Math.sin(t);
      if (i === 0 && r === inner) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
  }
  shape.closePath();
  return shape;
}

/** A box reaching from (x0, y0) to (x1, y1) in the xy plane. */
function strut(x0: number, y0: number, x1: number, y1: number, thickness: number, depth: number, material: Mesh["material"]): Mesh {
  const length = Math.hypot(x1 - x0, y1 - y0);
  const mesh = new Mesh(new BoxGeometry(thickness, length, depth), material);
  mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0);
  mesh.rotation.z = Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2;
  return mesh;
}

export function createView(ctx: ViewContext, model: EscapementModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  const backboard = new Mesh(new BoxGeometry(1, 1.8, 0.06), materials.get("wood"));
  backboard.position.set(0, 0.95, -0.15);
  const base = new Mesh(new BoxGeometry(0.9, 0.06, 0.4), materials.get("wood"));
  base.position.set(0, 0.03, 0);
  root.add(backboard, base);

  // Escape wheel: behind the anchor.
  const wheel = new Mesh(new ExtrudeGeometry(wheelShape(), { depth: 0.03, bevelEnabled: false }), materials.get("brass"));
  wheel.position.z = -0.06;
  const wheelArbor = new Group();
  wheelArbor.position.set(0, WHEEL_Y, 0);
  wheelArbor.add(wheel);
  const hub = new Mesh(new CylinderGeometry(0.025, 0.025, 0.12, 12), materials.get("steel"));
  hub.rotation.x = Math.PI / 2;
  hub.position.z = -0.05;
  wheelArbor.add(hub);
  root.add(wheelArbor);

  // Anchor: two arms from the pivot down to the wheel's top, ending in the pallets.
  const anchor = new Group();
  anchor.position.set(0, PIVOT_Y, 0);
  const palletY = WHEEL_Y - PIVOT_Y + WHEEL_RADIUS * Math.cos(PALLET_ANGLE);
  const palletX = WHEEL_RADIUS * Math.sin(PALLET_ANGLE);
  const anchorBody = new Group();
  anchorBody.add(strut(0, 0, -palletX, palletY, 0.018, 0.03, materials.get("steel")));
  anchorBody.add(strut(0, 0, palletX, palletY, 0.018, 0.03, materials.get("steel")));
  const arbor = new Mesh(new CylinderGeometry(0.02, 0.02, 0.2, 12), materials.get("steel"));
  arbor.rotation.x = Math.PI / 2;
  anchorBody.add(arbor);
  anchor.add(anchorBody);

  // Pallets: the hardened faces the teeth push against. Visible in the cutaway.
  const pallets = new Group();
  for (const side of [-1, 1]) {
    const pallet = new Mesh(new BoxGeometry(0.05, 0.03, 0.05), materials.get("brass"));
    pallet.position.set(side * palletX, palletY, 0);
    pallet.rotation.z = side * 0.5;
    pallets.add(pallet);
  }
  pallets.visible = false;
  anchor.add(pallets);
  root.add(anchor);

  // Pendulum: hangs from the anchor's arbor; the rod is a unit box scaled to the length.
  const pendulum = new Group();
  pendulum.position.set(0, PIVOT_Y, 0.1);
  const rod = new Mesh(new BoxGeometry(0.012, 1, 0.012), materials.get("steel"));
  const bob = new Mesh(new CylinderGeometry(0.07, 0.07, 0.03, 24), materials.get("brass"));
  bob.rotation.x = Math.PI / 2;
  pendulum.add(rod, bob);
  root.add(pendulum);

  // Front glass: the case. The cutaway removes it.
  const caseGlass = new Mesh(new BoxGeometry(0.8, 0.8, 0.02), materials.get("glass"));
  caseGlass.position.set(0, 1.45, 0.2);
  root.add(caseGlass);

  ctx.part("pendulum", rod);
  ctx.part("bob", bob);
  ctx.part("anchor", anchorBody);
  ctx.part("escapeWheel", wheelArbor);
  ctx.part("case", caseGlass);
  ctx.part("pallets", pallets);

  let shownLength = -1;
  let lastBeats = model.beats;
  return {
    root,
    sync() {
      if (model.length !== shownLength) {
        shownLength = model.length;
        rod.scale.y = shownLength;
        rod.position.y = -shownLength / 2;
        bob.position.y = -shownLength;
      }
      pendulum.rotation.z = model.angle;
      anchor.rotation.z = model.angle;
      wheelArbor.rotation.z = -model.wheelAngle;
      const beats = model.beats;
      if (beats !== lastBeats) {
        // A beat is a tooth meeting a pallet: tick on one side, a lower tock on the other.
        if (ctx.state.playing && beats > lastBeats) ctx.audio.impulse(anchor, { preset: "tick", pitch: beats % 2 === 0 ? 0.85 : 1, gain: 0.8 });
        lastBeats = beats;
      }
    },
    setCutaway(on) {
      caseGlass.visible = !on;
      pallets.visible = on;
    },
  };
}
