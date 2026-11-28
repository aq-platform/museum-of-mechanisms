import { BoxGeometry, CylinderGeometry, Group, Mesh, SphereGeometry } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { CROWN_TEETH } from "./model";
import type { VergeModel } from "./model";

const SHAFT_X = 0;
const CROWN_Y = 0.55;
const CROWN_RADIUS = 0.1;
const BAR_HALF = 0.42;

export function createView(ctx: ViewContext, model: VergeModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  // Frame: a base, two posts, a top beam that holds the shaft, and a front board over the movement.
  const frame = new Group();
  const base = new Mesh(new BoxGeometry(0.9, 0.06, 0.6), materials.get("wood"));
  base.position.y = 0.03;
  const beam = new Mesh(new BoxGeometry(0.9, 0.05, 0.12), materials.get("wood"));
  beam.position.set(0, 1.18, 0);
  frame.add(base, beam);
  for (const x of [-0.42, 0.42]) {
    const post = new Mesh(new BoxGeometry(0.06, 1.2, 0.06), materials.get("wood"));
    post.position.set(x, 0.6, 0);
    frame.add(post);
  }
  const frontBoard = new Mesh(new BoxGeometry(0.8, 0.5, 0.03), materials.get("wood"));
  frontBoard.position.set(0, 0.55, 0.2);
  frame.add(frontBoard);

  // Verge shaft with its two pallets, turning with the foliot.
  const swing = new Group();
  swing.position.x = SHAFT_X;
  const verge = new Mesh(new CylinderGeometry(0.012, 0.012, 1.1, 12), materials.get("steel"));
  verge.position.y = 0.6;
  const pallets = new Group();
  for (const [y, sign] of [[CROWN_Y + CROWN_RADIUS, 1], [CROWN_Y - CROWN_RADIUS, -1]] as const) {
    const pallet = new Mesh(new BoxGeometry(0.1, 0.012, 0.025), materials.get("steel"));
    pallet.position.set(0.02 * sign, y, 0.0);
    pallet.rotation.y = sign * 0.6;
    pallets.add(pallet);
  }
  const foliot = new Mesh(new BoxGeometry(BAR_HALF * 2, 0.02, 0.02), materials.get("steel"));
  foliot.position.y = 1.08;
  const weights = new Group();
  const weightMeshes = [-1, 1].map(() => {
    const w = new Mesh(new SphereGeometry(0.05, 16, 12), materials.get("brass"));
    w.position.y = 1.08;
    weights.add(w);
    return w;
  });
  swing.add(verge, pallets, foliot, weights);

  // Crown wheel: a horizontal axle, a disc and teeth round the rim.
  const crown = new Group();
  crown.position.set(SHAFT_X - 0.0, CROWN_Y, -CROWN_RADIUS - 0.03);
  const disc = new Mesh(new CylinderGeometry(CROWN_RADIUS, CROWN_RADIUS, 0.012, 26), materials.get("brass"));
  disc.rotation.z = Math.PI / 2;
  crown.add(disc);
  for (let i = 0; i < CROWN_TEETH; i++) {
    const a = (i / CROWN_TEETH) * Math.PI * 2;
    const tooth = new Mesh(new BoxGeometry(0.05, 0.016, 0.016), materials.get("brass"));
    tooth.position.set(0.025, Math.sin(a) * CROWN_RADIUS, Math.cos(a) * CROWN_RADIUS);
    tooth.rotation.x = -a;
    crown.add(tooth);
  }
  const axle = new Mesh(new CylinderGeometry(0.008, 0.008, 0.3, 8), materials.get("steel"));
  axle.rotation.z = Math.PI / 2;
  crown.add(axle);

  const casing = new Mesh(new BoxGeometry(1, 1.3, 0.7), materials.get("glass"));
  casing.position.y = 0.67;

  root.add(frame, swing, crown, casing);

  ctx.part("foliot", foliot);
  ctx.part("weights", weights);
  ctx.part("verge", verge);
  ctx.part("pallets", pallets);
  ctx.part("crownWheel", crown);
  ctx.part("frame", frame);
  ctx.part("casing", casing);

  let lastTicks = model.ticks;
  let shownWheel = model.wheelAngle;
  const place = (): void => {
    swing.rotation.y = model.foliotAngle;
    weightMeshes[0]?.position.set(-model.weightRadius, 1.08, 0);
    weightMeshes[1]?.position.set(model.weightRadius, 1.08, 0);
    shownWheel += (model.wheelAngle - shownWheel) * 0.35;
    crown.rotation.x = shownWheel;
  };
  place();

  return {
    root,
    sync() {
      place();
      const ticks = model.ticks;
      if (ticks > lastTicks && ctx.state.playing) {
        ctx.audio.impulse(pallets, { preset: "tick", pitch: model.pallet > 0 ? 1.1 : 0.9, gain: 0.6 });
      }
      lastTicks = ticks;
    },
    setCutaway(on) {
      casing.visible = !on;
      frontBoard.visible = !on;
    },
  };
}
