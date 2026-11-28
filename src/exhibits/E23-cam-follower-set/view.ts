import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Shape, TorusGeometry } from "three";
import { createShaft, LivePlot, Spring } from "../../lib/parts";
import type { ExhibitView, ViewContext } from "../types";
import { BASE_RADIUS, CAM_IDS, DIAGRAM_BINS, OUTLINE_SAMPLES, profileLift } from "./model";
import type { CamId, CamSetModel } from "./model";

const TAU = 2 * Math.PI;
/** Height of the camshaft above the plinth top, and the spacing of the four cams along it (along the hall). */
const SHAFT_Y = 0.5;
const CAM_Z = [-0.6, -0.2, 0.2, 0.6] as const;
const CAM_THICKNESS = 0.05;
const POST_Z = 0.84;
const BRIDGE_Y = 0.8;
const ROD_LENGTH = 0.34;
const COLLAR_ABOVE_TIP = 0.07;
const SPRING_REST = 0.12;
const BOARD_Y = 1.2;
const PLOT_WIDTH = 0.36;
const PLOT_HEIGHT = 0.27;
/** The plot's lift axis, in millimetres, the same for every cam so their strokes can be compared. */
const LIFT_AXIS: readonly [number, number] = [-5, 85];

const PITCHES: Record<CamId, number> = { eccentric: 1, snail: 0.7, heart: 1.2, dwell: 0.9 };

/** The outline of a cam, in the plane of the cam (x, y), centred on the shaft. */
function camGeometry(outline: Float64Array): ExtrudeGeometry {
  const shape = new Shape();
  const stride = OUTLINE_SAMPLES / 360;
  for (let i = 0; i < OUTLINE_SAMPLES; i += stride) {
    const a = (i * TAU) / OUTLINE_SAMPLES;
    const r = BASE_RADIUS + (outline[i] as number);
    if (i === 0) shape.moveTo(r * Math.cos(a), r * Math.sin(a));
    else shape.lineTo(r * Math.cos(a), r * Math.sin(a));
  }
  // The snail's radial edge: the last vertex has the full lift, and the shape closes back on the first.
  const last = BASE_RADIUS + (outline[OUTLINE_SAMPLES] as number);
  shape.lineTo(last * Math.cos(TAU - 1e-6), last * Math.sin(TAU - 1e-6));
  const g = new ExtrudeGeometry(shape, { depth: CAM_THICKNESS, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -CAM_THICKNESS / 2);
  return g;
}

export function createView(ctx: ViewContext, model: CamSetModel): ExhibitView {
  const wood = ctx.materials.get("wood");
  const brass = ctx.materials.get("brass");
  const steel = ctx.materials.get("steel");
  const root = new Group();

  const frame = new Group();
  const base = new Mesh(new BoxGeometry(0.5, 0.04, 1.78), wood);
  base.position.y = 0.02;
  frame.add(base);
  for (const side of [-1, 1]) {
    const post = new Mesh(new BoxGeometry(0.06, 1.42, 0.06), wood);
    post.position.set(0, 0.04 + 0.71, side * POST_Z);
    frame.add(post);
  }
  const board = new Mesh(new BoxGeometry(0.02, 0.34, 1.62), wood);
  board.position.set(0, BOARD_Y, 0);
  frame.add(board);
  const bridge = new Mesh(new BoxGeometry(0.09, 0.05, 1.62), wood);
  bridge.position.set(0, BRIDGE_Y, 0);
  frame.add(bridge);

  const camshaft = createShaft(1.76, 0.014, steel);
  camshaft.position.y = SHAFT_Y;

  const camMeshes: Mesh[] = [];
  const followers = new Group();
  const springs = new Group();
  const rods: Mesh[] = [];
  const collars: Mesh[] = [];
  const spring: Spring[] = [];
  const rings = new Group();
  rings.visible = false;
  const reachRings: Mesh[] = [];
  const camParts = new Map<CamId, Mesh>();

  CAM_IDS.forEach((id, i) => {
    const z = CAM_Z[i] as number;
    const cam = new Mesh(camGeometry((model.cams[i] as { outline: Float64Array }).outline), brass);
    cam.position.set(0, SHAFT_Y, z);
    camMeshes.push(cam);
    camParts.set(id, cam);

    const rod = new Mesh(new CylinderGeometry(0.006, 0.006, ROD_LENGTH, 12), steel);
    const tip = new Mesh(new CylinderGeometry(0.0015, 0.006, 0.02, 12), steel);
    tip.position.y = -ROD_LENGTH / 2 - 0.01;
    rod.add(tip);
    rod.position.z = z;
    rods.push(rod);
    const collar = new Mesh(new CylinderGeometry(0.016, 0.016, 0.012, 16), steel);
    collar.position.z = z;
    collars.push(collar);
    followers.add(rod, collar);

    const coil = new Spring({ coils: 6, radius: 0.012, wireRadius: 0.0015, restLength: SPRING_REST, stiffness: 400 }, steel);
    coil.mesh.rotation.x = -Math.PI / 2;
    coil.mesh.position.z = z;
    spring.push(coil);
    springs.add(coil.mesh);

    const baseRing = new Mesh(new TorusGeometry(BASE_RADIUS, 0.003, 6, 96), brass);
    baseRing.position.set(0, SHAFT_Y, z + CAM_THICKNESS / 2 + 0.004);
    const reach = new Mesh(new TorusGeometry(1, 0.003, 6, 96), brass);
    reach.position.copy(baseRing.position);
    reachRings.push(reach);
    rings.add(baseRing, reach);
  });

  const diagrams = new Group();
  const plots: LivePlot[] = [];
  const xs = new Float64Array(DIAGRAM_BINS);
  for (let k = 0; k < DIAGRAM_BINS; k++) xs[k] = k;
  const planeGeometry = new PlaneGeometry(PLOT_WIDTH, PLOT_HEIGHT);
  CAM_IDS.forEach((_id, i) => {
    const plot = new LivePlot({ width: 320, height: 240, x: [0, 360], y: LIFT_AXIS, capacity: DIAGRAM_BINS });
    plots.push(plot);
    const material = new MeshBasicMaterial({ map: plot.texture, toneMapped: false });
    // One face towards each side of the hall, so the chart reads from either aisle.
    for (const side of [1, -1]) {
      const plane = new Mesh(planeGeometry, material);
      plane.position.set(side * 0.0115, BOARD_Y, CAM_Z[i] as number);
      plane.rotation.y = (side * Math.PI) / 2;
      diagrams.add(plane);
    }
  });

  root.add(frame, camshaft, ...camMeshes, followers, springs, rings, diagrams);
  ctx.part("frame", frame);
  ctx.part("camshaft", camshaft);
  ctx.part("eccentricCam", camParts.get("eccentric") as Mesh);
  ctx.part("snailCam", camParts.get("snail") as Mesh);
  ctx.part("heartCam", camParts.get("heart") as Mesh);
  ctx.part("dwellCam", camParts.get("dwell") as Mesh);
  ctx.part("followers", followers);
  ctx.part("returnSprings", springs);
  ctx.part("diagrams", diagrams);
  ctx.part("baseCircles", rings);

  const profileMm = new Float64Array(DIAGRAM_BINS);
  const measuredMm = new Float64Array(DIAGRAM_BINS);
  const reference = new Float64Array(1);
  const now = new Float64Array(1);

  function labels(): void {
    plots.forEach((plot, i) => {
      const id = CAM_IDS[i] as CamId;
      plot.layout.title = ctx.strings.get(`cam.${id}`);
      plot.layout.xLabel = ctx.strings.get("plot.angle");
      plot.layout.yLabel = ctx.strings.get("plot.lift");
      plot.series.length = 0;
      plot.addSeries(ctx.strings.get("plot.profile"), "#7f93a6");
      plot.addSeries(ctx.strings.get("plot.follower"), "#f2b84b");
      plot.addSeries("", "#ffffff", 2);
    });
  }

  let revision = -1;
  function refit(): void {
    revision = model.revision;
    const eccentric = camMeshes[0] as Mesh;
    eccentric.geometry.dispose();
    eccentric.geometry = camGeometry((model.cams[0] as { outline: Float64Array }).outline);
    CAM_IDS.forEach((id, i) => {
      const reach = reachRings[i] as Mesh;
      reach.geometry.dispose();
      const cam = model.cams[i] as { outline: Float64Array };
      let top = 0;
      for (const v of cam.outline) if (v > top) top = v;
      reach.geometry = new TorusGeometry(BASE_RADIUS + top, 0.003, 6, 96);
      for (let k = 0; k < DIAGRAM_BINS; k++) profileMm[k] = 1000 * profileLift(id, (k * TAU) / DIAGRAM_BINS, model.eccentricity);
      (plots[i] as LivePlot).series[0]?.replace(xs, profileMm);
    });
  }

  let drawnBin = -1;
  let drawnRevision = -1;
  function draw(): void {
    const bin = Math.floor((model.angle / TAU) * DIAGRAM_BINS);
    CAM_IDS.forEach((_id, i) => {
      const cam = model.cams[i] as { diagram: Float64Array; lift: number };
      const plot = plots[i] as LivePlot;
      for (let k = 0; k < DIAGRAM_BINS; k++) measuredMm[k] = 1000 * (cam.diagram[k] as number);
      plot.series[1]?.replace(xs, measuredMm);
      reference[0] = (model.angle / TAU) * 360;
      now[0] = 1000 * cam.lift;
      plot.series[2]?.replace(reference, now);
      plot.draw();
    });
    drawnBin = bin;
    drawnRevision = model.revision;
  }

  const beats = CAM_IDS.map((id) => (model.cams[CAM_IDS.indexOf(id)] as { beats: number }).beats);

  function sync(): void {
    if (model.revision !== revision) refit();
    const psi = Math.PI / 2 - model.angle;
    CAM_IDS.forEach((id, i) => {
      const cam = model.cams[i] as { lift: number; beats: number };
      (camMeshes[i] as Mesh).rotation.z = psi;
      const tipY = SHAFT_Y + BASE_RADIUS + cam.lift;
      (rods[i] as Mesh).position.y = tipY + ROD_LENGTH / 2;
      const collarY = tipY + COLLAR_ABOVE_TIP;
      (collars[i] as Mesh).position.y = collarY;
      const s = spring[i] as Spring;
      const coil = s.mesh;
      const length = Math.round((BRIDGE_Y - 0.025 - (collarY + 0.006)) / 0.0005) * 0.0005;
      s.setLength(length);
      coil.position.y = collarY + 0.006;
      if (cam.beats !== beats[i]) {
        beats[i] = cam.beats;
        ctx.audio.impulse(rods[i] as Mesh, { preset: id === "snail" ? "clank" : "tick", pitch: PITCHES[id], gain: 0.6 });
      }
    });
    const bin = Math.floor((model.angle / TAU) * DIAGRAM_BINS);
    if (bin !== drawnBin || model.revision !== drawnRevision) draw();
  }

  ctx.strings.changes.on(() => {
    labels();
    drawnBin = -1;
  });

  labels();
  refit();
  draw();
  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      rings.visible = on;
    },
  };
}
