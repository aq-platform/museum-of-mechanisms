import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, SphereGeometry, TorusGeometry, Vector3 } from "three";
import type { Material } from "three";
import { createTextTexture } from "../../core/text-texture";
import { LivePlot, createRod, placeRod } from "../../lib/parts";
import type { PlotSeries } from "../../lib/parts";
import type { ExhibitView, ViewContext } from "../types";
import { COUPLER, CRANK, ROCKER, SAMPLES } from "./model";
import type { StraightLineModel, StrokeAnalysis } from "./model";

const BOARD = 1.76;
const BOARD_THICKNESS = 0.04;
const TOP = BOARD_THICKNESS;
/** Where each linkage's origin sits on the board, and the board's z for model y = 0. */
const INVERSOR_X = -0.8;
const WATT_X = -0.2;
const BASE_Z = 0.1;
const LAYER_LOW = TOP + 0.04;
const LAYER_MID = TOP + 0.07;
const LAYER_HIGH = TOP + 0.1;
const ROD = 0.011;
const PLOT_WIDTH = 0.9;
const PLOT_HEIGHT = 0.5;
const PLOT_TILT = -0.3;
const BLUE = "#5ec8ff";
const AMBER = "#ffb454";

function pin(material: Material, radius: number, from: number, to: number): Mesh<CylinderGeometry> {
  const mesh = new Mesh(new CylinderGeometry(radius, radius, to - from, 18), material);
  mesh.position.y = (from + to) / 2;
  return mesh;
}

export function createView(ctx: ViewContext, model: StraightLineModel): ExhibitView {
  const wood = ctx.materials.get("wood");
  const brass = ctx.materials.get("brass");
  const steel = ctx.materials.get("steel");
  const root = new Group();

  const inversorX = (x: number): number => INVERSOR_X + x;
  const wattX = (x: number): number => WATT_X + x;
  const worldZ = (y: number): number => BASE_Z - y;
  const at = new Vector3();
  const to = new Vector3();
  function lay(rod: Mesh, x1: number, y1: number, x2: number, y2: number, height: number, toWorldX: (x: number) => number): void {
    placeRod(rod, at.set(toWorldX(x1), height, worldZ(y1)), to.set(toWorldX(x2), height, worldZ(y2)));
  }
  const rod = (height: number): Mesh => createRod(new Vector3(0, height, 0), new Vector3(0, height, 0.1), ROD, brass);

  // The board with the four fixed pivots, and a name plate for each linkage.
  const frame = new Group();
  const board = new Mesh(new BoxGeometry(BOARD, BOARD_THICKNESS, BOARD), wood);
  board.position.y = BOARD_THICKNESS / 2;
  frame.add(board);
  const post = (x: number, y: number, height: number): Mesh => {
    const p = pin(steel, 0.024, TOP, height);
    p.position.x = x;
    p.position.z = worldZ(y);
    frame.add(p);
    return p;
  };
  post(inversorX(0), 0, LAYER_HIGH + 0.03);
  post(inversorX(CRANK), 0, LAYER_LOW + 0.03);
  post(wattX(0), 0, LAYER_LOW + 0.03);
  const wattSecondPost = post(wattX(ROCKER * (1 + model.rockerRatio)), COUPLER, LAYER_LOW + 0.03);

  const labels: { key: string; x: number; texture: ReturnType<typeof createTextTexture> }[] = [];
  for (const [key, x] of [
    ["label.inversor", -0.55],
    ["label.watt", 0.2],
  ] as const) {
    const texture = createTextTexture("", { width: 512, height: 80, fontSize: 40, color: "#14202b", background: "#efe7cf", bold: true, padding: 12, align: "center" });
    const plate = new Mesh(new PlaneGeometry(0.5, 0.078), new MeshBasicMaterial({ map: texture.texture, toneMapped: false }));
    plate.rotation.x = -Math.PI / 2;
    plate.position.set(x, TOP + 0.002, 0.78);
    frame.add(plate);
    labels.push({ key, x, texture });
  }

  // Peaucellier-Lipkin: crank, two arms from O, and the rhombus.
  const crankRod = rod(LAYER_LOW);
  const crankPin = pin(steel, 0.02, LAYER_LOW - 0.01, LAYER_HIGH + 0.02);
  const crank = new Group();
  crank.add(crankRod, crankPin);
  const armA = rod(LAYER_MID);
  const armB = rod(LAYER_MID);
  const sidePA = rod(LAYER_HIGH);
  const sidePB = rod(LAYER_HIGH);
  const sideAR = rod(LAYER_HIGH);
  const sideBR = rod(LAYER_HIGH);
  const pinA = pin(steel, 0.02, LAYER_MID - 0.01, LAYER_HIGH + 0.02);
  const pinB = pin(steel, 0.02, LAYER_MID - 0.01, LAYER_HIGH + 0.02);
  const rhombus = new Group();
  rhombus.add(armA, armB, sidePA, sidePB, sideAR, sideBR, pinA, pinB);
  const inversorPen = pin(steel, 0.018, TOP, LAYER_HIGH + 0.06);

  // Watt: two rockers, the coupler between their ends, and the tracing point.
  const rockerOne = rod(LAYER_LOW);
  const rockerTwo = rod(LAYER_LOW);
  const wattRockers = new Group();
  wattRockers.add(rockerOne, rockerTwo);
  const wattCoupler = new Group();
  const couplerRod = rod(LAYER_MID);
  const wattPinA = pin(steel, 0.02, LAYER_LOW - 0.01, LAYER_MID + 0.02);
  const wattPinB = pin(steel, 0.02, LAYER_LOW - 0.01, LAYER_MID + 0.02);
  wattCoupler.add(couplerRod, wattPinA, wattPinB);
  const wattPen = pin(steel, 0.018, TOP, LAYER_MID + 0.06);

  // The deviation plot stands at the back of the board, tilted toward the visitor.
  const plot = new LivePlot({ width: 576, height: 320, capacity: SAMPLES + 1, markers: true });
  const plotGroup = new Group();
  const display = new Mesh(new PlaneGeometry(PLOT_WIDTH, PLOT_HEIGHT), new MeshBasicMaterial({ map: plot.texture, toneMapped: false }));
  display.position.z = 0.02;
  const backing = new Mesh(new BoxGeometry(PLOT_WIDTH + 0.04, PLOT_HEIGHT + 0.04, 0.03), wood);
  plotGroup.add(backing, display);
  plotGroup.rotation.x = PLOT_TILT;
  plotGroup.position.set(0.1, TOP + (PLOT_HEIGHT / 2 + 0.02) * Math.cos(PLOT_TILT), -0.68);

  // Cutaway: the circle P is made to follow, each linkage's ideal line, and the path Watt's tracing point really takes.
  const guides = new Group();
  guides.visible = false;
  const circle = new Mesh(new TorusGeometry(CRANK, 0.004, 6, 96), brass);
  circle.rotation.x = Math.PI / 2;
  circle.position.set(inversorX(CRANK), TOP + 0.005, worldZ(0));
  const idealInversor = new Mesh(new BoxGeometry(0.006, 0.006, 1), steel);
  const idealWatt = new Mesh(new BoxGeometry(0.006, 0.006, 1), steel);
  const wattPath = new InstancedMesh(new SphereGeometry(0.006, 8, 6).translate(0, TOP + 0.008, 0), brass, SAMPLES);
  wattPath.frustumCulled = false;
  guides.add(circle, idealInversor, idealWatt, wattPath);

  root.add(frame, crank, rhombus, inversorPen, wattRockers, wattCoupler, wattPen, plotGroup, guides);
  ctx.part("frame", frame);
  ctx.part("crank", crank);
  ctx.part("rhombus", rhombus);
  ctx.part("inversorPen", inversorPen);
  ctx.part("wattRockers", wattRockers);
  ctx.part("wattCoupler", wattCoupler);
  ctx.part("wattPen", wattPen);
  ctx.part("deviationPlot", plotGroup);

  const dot = new Matrix4();
  function place(line: Mesh, s: StrokeAnalysis, toWorldX: (x: number) => number): void {
    const last = SAMPLES - 1;
    const x1 = toWorldX(s.x[0] as number);
    const z1 = worldZ(s.y[0] as number);
    const x2 = toWorldX(s.x[last] as number);
    const z2 = worldZ(s.y[last] as number);
    const length = Math.hypot(x2 - x1, z2 - z1) * 1.2;
    line.position.set((x1 + x2) / 2, TOP + 0.005, (z1 + z2) / 2);
    line.rotation.y = Math.atan2(x2 - x1, z2 - z1);
    line.scale.z = length;
  }

  let curves: PlotSeries[] = [];
  let live: PlotSeries[] = [];
  function buildSeries(): void {
    plot.series.length = 0;
    const withGap = (series: PlotSeries, s: StrokeAnalysis): void => {
      // A trailing gap keeps the plot from drawing an end-of-curve marker; the marker is for the live point.
      series.replace([...s.alongPercent, 0], [...s.errorPercent, Number.NaN]);
    };
    curves = [plot.addSeries(ctx.strings.get("label.inversor"), BLUE), plot.addSeries(ctx.strings.get("label.watt"), AMBER)];
    live = [plot.addSeries("", BLUE), plot.addSeries("", AMBER)];
    withGap(curves[0] as PlotSeries, model.inversorStroke);
    withGap(curves[1] as PlotSeries, model.wattStroke);
  }
  function retitle(): void {
    plot.layout.title = ctx.strings.get("plot.title");
    plot.layout.xLabel = ctx.strings.get("plot.xLabel");
    plot.layout.yLabel = ctx.strings.get("plot.yLabel");
    plot.layout.x = [-50, 50];
    for (const { key, texture } of labels) texture.setText(ctx.strings.get(key));
    buildSeries();
  }
  ctx.strings.changes.on(retitle);

  let revision = -1;
  function refit(): void {
    revision = model.revision;
    place(idealInversor, model.inversorStroke, inversorX);
    place(idealWatt, model.wattStroke, wattX);
    for (let i = 0; i < SAMPLES; i++) {
      dot.makeTranslation(wattX(model.wattStroke.x[i] as number), 0, worldZ(model.wattStroke.y[i] as number));
      wattPath.setMatrixAt(i, dot);
    }
    wattPath.instanceMatrix.needsUpdate = true;
    wattSecondPost.position.x = wattX(ROCKER * (1 + model.rockerRatio));
    buildSeries();
  }

  let quarters = model.quarters;

  function sync(): void {
    if (model.revision !== revision) refit();
    const p = model.inversor;
    lay(crankRod, CRANK, 0, p.px, p.py, LAYER_LOW, inversorX);
    crankPin.position.set(inversorX(p.px), crankPin.position.y, worldZ(p.py));
    lay(armA, 0, 0, p.ax, p.ay, LAYER_MID, inversorX);
    lay(armB, 0, 0, p.bx, p.by, LAYER_MID, inversorX);
    lay(sidePA, p.px, p.py, p.ax, p.ay, LAYER_HIGH, inversorX);
    lay(sidePB, p.px, p.py, p.bx, p.by, LAYER_HIGH, inversorX);
    lay(sideAR, p.ax, p.ay, p.rx, p.ry, LAYER_HIGH, inversorX);
    lay(sideBR, p.bx, p.by, p.rx, p.ry, LAYER_HIGH, inversorX);
    pinA.position.set(inversorX(p.ax), pinA.position.y, worldZ(p.ay));
    pinB.position.set(inversorX(p.bx), pinB.position.y, worldZ(p.by));
    inversorPen.position.set(inversorX(p.rx), inversorPen.position.y, worldZ(p.ry));

    const w = model.watt;
    const second = ROCKER * (1 + model.rockerRatio);
    lay(rockerOne, 0, 0, w.ax, w.ay, LAYER_LOW, wattX);
    lay(rockerTwo, second, COUPLER, w.bx, w.by, LAYER_LOW, wattX);
    lay(couplerRod, w.ax, w.ay, w.bx, w.by, LAYER_MID, wattX);
    wattPinA.position.set(wattX(w.ax), wattPinA.position.y, worldZ(w.ay));
    wattPinB.position.set(wattX(w.bx), wattPinB.position.y, worldZ(w.by));
    wattPen.position.set(wattX(w.px), wattPen.position.y, worldZ(w.py));

    const [liveInversor, liveWatt] = live as [PlotSeries, PlotSeries];
    liveInversor.clear();
    liveWatt.clear();
    const ip = model.inversorStroke;
    const wp = model.wattStroke;
    liveInversor.push(...percentOf(ip, p.rx, p.ry));
    liveWatt.push(...percentOf(wp, w.px, w.py));
    plot.draw();

    if (model.quarters !== quarters) {
      quarters = model.quarters;
      const strokeEnd = quarters % 2 !== 0;
      ctx.audio.impulse(strokeEnd ? inversorPen : wattPen, { preset: strokeEnd ? "clank" : "tick", pitch: 0.8 + 0.1 * model.motorSpeed });
    }
  }

  retitle();
  refit();
  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      guides.visible = on;
    },
  };
}

/** Position along a stroke and sideways error of a point, both in percent of travel. */
function percentOf(s: StrokeAnalysis, x: number, y: number): [number, number] {
  const dx = x - s.originX;
  const dy = y - s.originY;
  return [((dx * s.directionX + dy * s.directionY) / s.travel) * 100, ((-dx * s.directionY + dy * s.directionX) / s.travel) * 100];
}
