import { BoxGeometry, CylinderGeometry, Group, Mesh, SphereGeometry, TorusGeometry, Vector3 } from "three";
import type { Object3D } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { ARM } from "./model";
import type { GovernorModel } from "./model";

const PIVOT_Y = 1.2;
const BEAM_HALF = 0.5;
const FLY = { x: 0.5, y: 0.65 };
const CRANK = 0.12;
const CYL_X = -0.5;
const GOV = { x: -0.15, z: 0.55, top: 1.05 };
const VALVE = { x: CYL_X, y: 0.65, z: 0.4 };

/** Stretches a unit-height box between two points. */
function span(mesh: Object3D, a: Vector3, b: Vector3): void {
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.scale.set(1, a.distanceTo(b), 1);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
}

export function createView(ctx: ViewContext, model: GovernorModel): ExhibitView {
  const { materials } = ctx;
  const brass = materials.get("brass");
  const steel = materials.get("steel");
  const wood = materials.get("wood");
  const root = new Group();
  const bar = new BoxGeometry(1, 1, 1);
  const rod = new CylinderGeometry(0.015, 0.015, 1, 8);
  const rodMesh = (material = steel): Mesh => new Mesh(rod, material);

  // Frame: base plate and two uprights carrying the beam pivot.
  const frame = new Group();
  const base = new Mesh(bar, wood);
  base.scale.set(1.7, 0.1, 1.3);
  base.position.set(0, 0.05, 0.1);
  frame.add(base);
  for (const z of [-0.14, 0.14]) {
    const post = new Mesh(bar, wood);
    post.scale.set(0.08, PIVOT_Y - 0.1, 0.06);
    post.position.set(0, 0.1 + (PIVOT_Y - 0.1) / 2, z);
    frame.add(post);
  }
  root.add(frame);

  // Beam.
  const beam = new Group();
  beam.position.set(0, PIVOT_Y, 0);
  const beamBar = new Mesh(bar, steel);
  beamBar.scale.set(2 * BEAM_HALF, 0.07, 0.07);
  beam.add(beamBar);
  const pin = new Mesh(new CylinderGeometry(0.04, 0.04, 0.3, 12), brass);
  pin.rotation.x = Math.PI / 2;
  beam.add(pin);
  root.add(beam);

  // Cylinder with its piston; the jacket hides the piston until the cutaway.
  const cylinder = new Mesh(new CylinderGeometry(0.14, 0.14, 0.6, 20), brass);
  cylinder.position.set(CYL_X, 0.4, 0);
  const chamber = new Mesh(new CylinderGeometry(0.14, 0.14, 0.6, 20), materials.get("glass"));
  chamber.position.copy(cylinder.position);
  chamber.visible = false;
  const piston = new Mesh(new CylinderGeometry(0.12, 0.12, 0.08, 20), steel);
  const pistonRod = rodMesh();
  const pistonGroup = new Group();
  pistonGroup.add(piston, pistonRod);
  root.add(cylinder, chamber, pistonGroup);

  // Connecting rod and flywheel.
  const connecting = new Mesh(new BoxGeometry(0.03, 1, 0.03), steel);
  root.add(connecting);
  const flywheel = new Group();
  flywheel.position.set(FLY.x, FLY.y, 0);
  const rim = new Mesh(new TorusGeometry(0.34, 0.04, 8, 32), brass);
  const hub = new Mesh(new CylinderGeometry(0.06, 0.06, 0.12, 12), steel);
  hub.rotation.x = Math.PI / 2;
  // The rim is round, so it stays still; its turning shows in the spokes and the crank pin.
  const turning = new Group();
  flywheel.add(rim, hub, turning);
  for (let i = 0; i < 3; i++) {
    const spoke = new Mesh(bar, brass);
    spoke.scale.set(0.68, 0.035, 0.035);
    spoke.rotation.z = (i * Math.PI) / 3;
    turning.add(spoke);
  }
  const crankPin = new Mesh(new CylinderGeometry(0.02, 0.02, 0.1, 8), steel);
  crankPin.rotation.x = Math.PI / 2;
  crankPin.position.set(CRANK, 0, 0);
  turning.add(crankPin);
  root.add(flywheel);

  // Governor: a spinning head with two balls, a sleeve and a link to the throttle.
  const spindle = new Mesh(new CylinderGeometry(0.02, 0.02, GOV.top - 0.1, 8), steel);
  spindle.position.set(GOV.x, 0.1 + (GOV.top - 0.1) / 2, GOV.z);
  const head = new Group();
  head.position.set(GOV.x, GOV.top, GOV.z);
  const arms: Group[] = [];
  const ballMeshes: Mesh[] = [];
  for (const side of [1, -1]) {
    const arm = new Group();
    const armBar = new Mesh(bar, steel);
    armBar.scale.set(0.012, ARM, 0.012);
    armBar.position.y = -ARM / 2;
    const ball = new Mesh(new SphereGeometry(0.045, 14, 10), brass);
    ball.position.y = -ARM;
    arm.add(armBar, ball);
    arm.userData.side = side;
    head.add(arm);
    arms.push(arm);
    ballMeshes.push(ball);
  }
  const sleeve = new Mesh(new CylinderGeometry(0.035, 0.035, 0.05, 12), steel);
  const link = new Mesh(new BoxGeometry(0.012, 1, 0.012), steel);
  root.add(spindle, head, sleeve, link);

  // Steam pipe with the throttle valve.
  const pipe = new Mesh(new CylinderGeometry(0.04, 0.04, 0.5, 12), brass);
  pipe.rotation.x = Math.PI / 2;
  pipe.position.set(CYL_X, VALVE.y, 0.3);
  const plate = new Mesh(new CylinderGeometry(0.036, 0.036, 0.008, 12), steel);
  plate.position.set(VALVE.x, VALVE.y, VALVE.z);
  const throttleValve = new Group();
  throttleValve.add(plate);
  root.add(pipe, throttleValve);

  ctx.part("flywheel", flywheel);
  ctx.part("beam", beam);
  ctx.part("cylinder", cylinder);
  ctx.part("piston", pistonGroup);
  ctx.part("connectingRod", connecting);
  ctx.part("governorBalls", head);
  ctx.part("sleeve", sleeve);
  ctx.part("throttleValve", throttleValve);
  ctx.part("frame", frame);

  const loop = ctx.audio.loop(head, { preset: "whir", rate: 1, gain: 0 });
  let lastStroke = model.strokes;
  const a = new Vector3();
  const b = new Vector3();

  return {
    root,
    sync() {
      const alpha = model.beamAngle;
      beam.rotation.z = alpha;
      const leftY = PIVOT_Y - BEAM_HALF * Math.sin(alpha);
      const rightY = PIVOT_Y + BEAM_HALF * Math.sin(alpha);
      const pistonY = 0.4 + (leftY - PIVOT_Y);
      piston.position.set(CYL_X, pistonY, 0);
      span(pistonRod, a.set(CYL_X, pistonY, 0), b.set(CYL_X, leftY, 0));
      turning.rotation.z = model.crankAngle;
      const pinX = FLY.x + CRANK * Math.cos(model.crankAngle);
      const pinY = FLY.y + CRANK * Math.sin(model.crankAngle);
      span(connecting, a.set(BEAM_HALF * Math.cos(alpha), rightY, 0), b.set(pinX, pinY, 0));

      head.rotation.y = model.spindleAngle;
      arms[0]?.rotation.set(0, 0, model.ballAngle);
      arms[1]?.rotation.set(0, 0, -model.ballAngle);
      const sleeveY = GOV.top - 0.6 * ARM * Math.cos(model.ballAngle) - 0.04;
      sleeve.position.set(GOV.x, sleeveY, GOV.z);
      const lever = 0.8 + 0.1 * model.throttle;
      span(link, a.set(GOV.x, sleeveY, GOV.z), b.set(VALVE.x, lever, VALVE.z));
      plate.rotation.x = ((1 - model.throttle) * Math.PI) / 2;

      const stroke = model.strokes;
      if (ctx.state.playing && stroke !== lastStroke) ctx.audio.impulse(cylinder, { preset: "clank", pitch: 0.7 + 0.1 * model.speed });
      lastStroke = stroke;
      loop.update({ rate: model.speed / model.setPoint, gain: ctx.state.playing ? 0.25 : 0 });
    },
    setCutaway(on) {
      cylinder.visible = !on;
      chamber.visible = on;
    },
  };
}
