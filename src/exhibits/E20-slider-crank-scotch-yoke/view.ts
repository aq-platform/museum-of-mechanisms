import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, TorusGeometry, Vector3 } from "three";
import { createPin, createRod, placeRod } from "../../lib/parts/rods";
import { LivePlot } from "../../lib/parts/plot";
import type { PlotSeries } from "../../lib/parts/plot-data";
import type { ExhibitView, ViewContext } from "../types";
import { CURVE_POINTS } from "./model";
import type { SliderYokeModel } from "./model";

const BOARD = 1.7;
const BOARD_THICKNESS = 0.04;
/** The crank shaft stands here, and the mechanism's line of travel runs along x through its z. */
const CRANK_X = -0.15;
const CRANK_Z = -0.3;
const PLOT_Z = 0.4;
const PLOT_WIDTH = 1.6;
const PLOT_HEIGHT = 0.72;
/** Heights above the plinth top. The slider-crank works low on the shaft and the yoke high, so nothing crosses. */
const LOW = BOARD_THICKNESS + 0.04;
const HIGH = BOARD_THICKNESS + 0.17;
const PIN_RISE = 0.06;
const PISTON_RADIUS = 0.045;
const PISTON_LENGTH = 0.11;
const YOKE_ROD = 0.25;
const YOKE_BAR_X = 0.032;
const YOKE_HALF_LENGTH = 0.26;
const HOUSING_SIZE = 0.14;

const SLIDER_COLOR = "#e8b04a";
const YOKE_COLOR = "#6ec3ff";

function copyCurve(from: PlotSeries, to: PlotSeries): void {
  to.clear();
  for (let i = 0; i < from.length; i++) to.push(from.x(i), from.y(i));
}

export function createView(ctx: ViewContext, model: SliderYokeModel): ExhibitView {
  const wood = ctx.materials.get("wood");
  const brass = ctx.materials.get("brass");
  const steel = ctx.materials.get("steel");
  const glass = ctx.materials.get("glass");
  const root = new Group();

  // The base: a board, the bearing block and the shaft.
  const board = new Mesh(new BoxGeometry(BOARD, BOARD_THICKNESS, BOARD), wood);
  board.position.y = BOARD_THICKNESS / 2;
  const block = new Mesh(new BoxGeometry(0.16, 0.04, 0.16), steel);
  block.position.set(CRANK_X, BOARD_THICKNESS + 0.02, CRANK_Z);
  const shaft = new Mesh(new CylinderGeometry(0.018, 0.018, 0.36, 20), steel);
  shaft.position.set(CRANK_X, BOARD_THICKNESS + 0.18, CRANK_Z);
  const frame = new Group();
  frame.add(board, block);

  // The crank: an arm and a pin on the shaft at each level.
  const armGeometry = new BoxGeometry(1, 0.02, 0.05);
  const hubGeometry = new CylinderGeometry(0.05, 0.05, 0.03, 24);
  const lowArm = new Mesh(armGeometry, brass);
  const highArm = new Mesh(armGeometry, brass);
  const lowHub = new Mesh(hubGeometry, brass);
  const highHub = new Mesh(hubGeometry, brass);
  lowHub.position.set(CRANK_X, LOW, CRANK_Z);
  highHub.position.set(CRANK_X, HIGH, CRANK_Z);
  const sliderPin = createPin(0.1, 0.014, steel);
  const yokePin = createPin(0.12, 0.014, steel);
  sliderPin.rotation.x = Math.PI / 2;
  yokePin.rotation.x = Math.PI / 2;
  // Guide circles of the two pins, shown in the cutaway.
  const circleLow = new Mesh(new TorusGeometry(1, 0.004, 6, 96), brass);
  const circleHigh = new Mesh(new TorusGeometry(1, 0.004, 6, 96), brass);
  for (const [circle, y] of [
    [circleLow, LOW + 0.012],
    [circleHigh, HIGH + 0.012],
  ] as const) {
    circle.rotation.x = Math.PI / 2;
    circle.position.set(CRANK_X, y, CRANK_Z);
    circle.visible = false;
  }
  const crank = new Group();
  crank.add(shaft, lowArm, highArm, lowHub, highHub, sliderPin, yokePin, circleLow, circleHigh);

  // The slider-crank: a connecting rod and a piston that only slides.
  const rod = createRod(new Vector3(0, 0, 0), new Vector3(1, 0, 0), 0.013, steel);
  const sliderPiston = new Mesh(new CylinderGeometry(PISTON_RADIUS, PISTON_RADIUS, PISTON_LENGTH, 24), brass);
  sliderPiston.rotation.z = Math.PI / 2;
  const sliderGroup = new Group();
  sliderGroup.add(sliderPiston);

  // The scotch yoke: a frame with a slot for the crank pin, and a rod to its piston.
  const yoke = new Group();
  const barGeometry = new BoxGeometry(0.028, 0.03, YOKE_HALF_LENGTH * 2);
  const innerBar = new Mesh(barGeometry, brass);
  const outerBar = new Mesh(barGeometry, brass);
  innerBar.position.x = YOKE_BAR_X;
  outerBar.position.x = -YOKE_BAR_X;
  const endGeometry = new BoxGeometry(YOKE_BAR_X * 2 + 0.028, 0.03, 0.03);
  const endNear = new Mesh(endGeometry, brass);
  const endFar = new Mesh(endGeometry, brass);
  endNear.position.z = YOKE_HALF_LENGTH;
  endFar.position.z = -YOKE_HALF_LENGTH;
  yoke.add(innerBar, outerBar, endNear, endFar);
  const yokeRod = createRod(new Vector3(0, 0, 0), new Vector3(-YOKE_ROD, 0, 0), 0.013, steel);
  const yokePiston = new Mesh(new CylinderGeometry(PISTON_RADIUS, PISTON_RADIUS, PISTON_LENGTH, 24), brass);
  yokePiston.rotation.z = Math.PI / 2;
  const yokePistonGroup = new Group();
  yokePistonGroup.add(yokePiston, yokeRod);

  // Glass housings round the sliding parts, hidden in the cutaway.
  const housingGeometry = new BoxGeometry(1, HOUSING_SIZE, HOUSING_SIZE);
  const sliderHousing = new Mesh(housingGeometry, glass);
  const yokeHousing = new Mesh(housingGeometry, glass);
  const housings = new Group();
  housings.add(sliderHousing, yokeHousing);

  // The live plot lies on the board in front of the mechanism.
  const plot = new LivePlot({ width: 640, height: 288, capacity: CURVE_POINTS, xWindow: 1 });
  const plotMesh = new Mesh(new PlaneGeometry(PLOT_WIDTH, PLOT_HEIGHT), new MeshBasicMaterial({ map: plot.texture, toneMapped: false }));
  plotMesh.rotation.x = -Math.PI / 2;
  plotMesh.position.set(0, BOARD_THICKNESS + 0.002, PLOT_Z);

  root.add(frame, crank, rod, sliderGroup, yoke, yokePistonGroup, housings, plotMesh);
  ctx.part("frame", frame);
  ctx.part("crank", crank);
  ctx.part("connectingRod", rod);
  ctx.part("sliderPiston", sliderGroup);
  ctx.part("yoke", yoke);
  ctx.part("yokePiston", yokePistonGroup);
  ctx.part("cylinders", housings);
  ctx.part("plot", plotMesh);

  /** Lays an arm of the crank from the shaft to a point at angle `a` and radius `r`. */
  function layArm(arm: Mesh, y: number, a: number, r: number): void {
    const length = r + 0.04;
    arm.scale.x = length;
    arm.position.set(CRANK_X + (Math.cos(a) * length) / 2, y, CRANK_Z + (Math.sin(a) * length) / 2);
    arm.rotation.y = -a;
  }

  let sizedFor = "";
  function resize(): void {
    const r = model.crankRadius;
    const l = model.rodLength;
    sizedFor = `${r}|${l}`;
    // The housings cover the wrist pin's travel plus the piston beyond it.
    const sliderFrom = CRANK_X + l - r - 0.05;
    const sliderTo = CRANK_X + l + r + PISTON_LENGTH + 0.03;
    sliderHousing.scale.x = sliderTo - sliderFrom;
    sliderHousing.position.set((sliderFrom + sliderTo) / 2, LOW + PIN_RISE, CRANK_Z);
    const yokeFrom = CRANK_X - r - 0.06 - YOKE_ROD - PISTON_LENGTH - 0.03;
    const yokeTo = CRANK_X - r - 0.06 - YOKE_ROD + r * 2 + 0.05;
    yokeHousing.scale.x = yokeTo - yokeFrom;
    yokeHousing.position.set((yokeFrom + yokeTo) / 2, HIGH + 0.08, CRANK_Z);
    circleLow.scale.set(r, r, 1);
    circleHigh.scale.set(r, r, 1);
    plot.layout.y = [-1.1 * r, 1.1 * r];
  }

  function retitle(): void {
    plot.layout.title = ctx.strings.get("plot.title");
    plot.layout.xLabel = ctx.strings.get("plot.xLabel");
    plot.layout.yLabel = ctx.strings.get("plot.yLabel");
    plot.series.length = 0;
    plot.addSeries(ctx.strings.get("plot.slider"), SLIDER_COLOR);
    plot.addSeries(ctx.strings.get("plot.yoke"), YOKE_COLOR);
    drawnRevision = -1;
  }
  let drawnRevision = -1;
  ctx.strings.changes.on(() => retitle());

  const a = new Vector3();
  const b = new Vector3();
  let strokes = model.strokes;

  function sync(): void {
    if (`${model.crankRadius}|${model.rodLength}` !== sizedFor) resize();
    const r = model.crankRadius;
    const l = model.rodLength;
    const theta = model.angle;

    // The slider-crank pin turns with the crank; the wrist pin at the rod's far end only slides.
    const px = CRANK_X + r * Math.cos(theta);
    const pz = CRANK_Z + r * Math.sin(theta);
    const wrist = CRANK_X + l + model.sliderDisplacement;
    layArm(lowArm, LOW, theta, r);
    sliderPin.position.set(px, LOW + PIN_RISE / 2 + 0.01, pz);
    placeRod(rod, a.set(px, LOW + PIN_RISE, pz), b.set(wrist, LOW + PIN_RISE, CRANK_Z));
    sliderGroup.position.set(wrist + PISTON_LENGTH / 2, LOW + PIN_RISE, CRANK_Z);

    // The yoke pin sits opposite, so the yoke frame is pushed outward as the slider's piston goes outward.
    const yx = CRANK_X - r * Math.cos(theta);
    const yz = CRANK_Z - r * Math.sin(theta);
    layArm(highArm, HIGH, theta + Math.PI, r);
    yokePin.position.set(yx, HIGH + 0.04, yz);
    yoke.position.set(yx, HIGH + 0.08, CRANK_Z);
    const rodStart = yx - YOKE_BAR_X - 0.014;
    yokePistonGroup.position.set(rodStart, HIGH + 0.08, CRANK_Z);
    yokePiston.position.set(-YOKE_ROD - PISTON_LENGTH / 2, 0, 0);

    if (model.curveRevision !== drawnRevision) {
      drawnRevision = model.curveRevision;
      copyCurve(model.sliderCurve, plot.series[0] as PlotSeries);
      copyCurve(model.yokeCurve, plot.series[1] as PlotSeries);
      plot.draw();
    }

    if (model.strokes !== strokes) {
      strokes = model.strokes;
      const pitch = 0.8 + 0.05 * model.crankSpeed;
      ctx.audio.impulse(sliderPiston, { preset: "tick", pitch, gain: 0.7 });
      ctx.audio.impulse(yokePiston, { preset: "tick", pitch: pitch * 0.8, gain: 0.7 });
    }
  }

  resize();
  retitle();
  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      housings.visible = !on;
      circleLow.visible = on;
      circleHigh.visible = on;
    },
  };
}
