import { BoxGeometry, BufferGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, SphereGeometry, TorusGeometry } from "three";
import { createTextTexture } from "../../core/text-texture";
import type { ExhibitView, ViewContext } from "../types";
import { TRACE_POINTS } from "./model";
import type { FourBarModel } from "./model";

const BOARD = 1.76;
const BOARD_THICKNESS = 0.04;
/** The mechanism is drawn at life size when it fits this area of the board, and scaled down to it otherwise. */
const FIT_WIDTH = 1.5;
const FIT_DEPTH = 1.3;
const FIT_MARGIN = 0.1;
/** The centre of the drawing area along the hall; the class plate sits in front of it. */
const AREA_Z = -0.1;
const PLATE_Z = 0.72;
const LAYER_LOW = BOARD_THICKNESS + 0.02;
const LAYER_HIGH = BOARD_THICKNESS + 0.05;

export function createView(ctx: ViewContext, model: FourBarModel): ExhibitView {
  const wood = ctx.materials.get("wood");
  const brass = ctx.materials.get("brass");
  const steel = ctx.materials.get("steel");
  const root = new Group();

  const board = new Mesh(new BoxGeometry(BOARD, BOARD_THICKNESS, BOARD), wood);
  board.position.y = BOARD_THICKNESS / 2;
  const postGeometry = new CylinderGeometry(0.03, 0.03, 0.12, 20);
  const leftPost = new Mesh(postGeometry, steel);
  const rightPost = new Mesh(postGeometry, steel);
  leftPost.position.y = BOARD_THICKNESS + 0.06;
  rightPost.position.y = BOARD_THICKNESS + 0.06;
  const frame = new Group();
  frame.add(board, leftPost, rightPost);

  const barGeometry = new BoxGeometry(1, 0.02, 0.045);
  const pinGeometry = new CylinderGeometry(0.026, 0.026, 0.07, 16);
  const crankBar = new Mesh(barGeometry, brass);
  const crankPin = new Mesh(pinGeometry, steel);
  const crank = new Group();
  crank.add(crankBar, crankPin);
  const couplerBar = new Mesh(barGeometry, brass);
  const couplerArm = new Mesh(barGeometry, brass);
  const coupler = new Group();
  coupler.add(couplerBar, couplerArm);
  const rockerBar = new Mesh(barGeometry, brass);
  const rockerPin = new Mesh(pinGeometry, steel);
  const rocker = new Group();
  rocker.add(rockerBar, rockerPin);
  const pen = new Mesh(new CylinderGeometry(0.014, 0.014, 0.1, 12), steel);
  pen.position.y = BOARD_THICKNESS + 0.1;

  // The dot sits on the board through its geometry, so the instances only slide across it.
  const curve = new InstancedMesh(new SphereGeometry(0.009, 8, 6).translate(0, BOARD_THICKNESS + 0.01, 0), brass, TRACE_POINTS);
  curve.frustumCulled = false;
  const hidden = new Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < TRACE_POINTS; i++) curve.setMatrixAt(i, hidden);

  const rings = new Group();
  rings.visible = false;
  const crankRing = new Mesh(new BufferGeometry(), brass);
  const rockerRing = new Mesh(new BufferGeometry(), brass);
  for (const ring of [crankRing, rockerRing]) {
    ring.rotation.x = Math.PI / 2;
    ring.position.y = BOARD_THICKNESS + 0.005;
    rings.add(ring);
  }

  const plate = createTextTexture("", { width: 512, height: 128, fontSize: 34, lineHeight: 40, color: "#14202b", background: "#efe7cf", bold: true, padding: 14, align: "center" });
  const plateMesh = new Mesh(new PlaneGeometry(0.64, 0.16), new MeshBasicMaterial({ map: plate.texture, toneMapped: false }));
  plateMesh.rotation.x = -Math.PI / 2;
  plateMesh.position.set(0, BOARD_THICKNESS + 0.002, PLATE_Z);

  root.add(frame, crank, coupler, rocker, pen, curve, rings, plateMesh);
  ctx.part("frame", frame);
  ctx.part("crank", crank);
  ctx.part("coupler", coupler);
  ctx.part("rocker", rocker);
  ctx.part("pen", pen);
  ctx.part("curve", curve);
  ctx.part("classPlate", plateMesh);
  ctx.part("reachRings", rings);

  let scale = 1;
  let centreX = 0;
  let centreY = 0;
  const wx = (x: number): number => (x - centreX) * scale;
  const wz = (y: number): number => (y - centreY) * scale + AREA_Z;

  function lay(bar: Mesh, x1: number, y1: number, x2: number, y2: number, height: number): void {
    const dx = wx(x2) - wx(x1);
    const dz = wz(y2) - wz(y1);
    bar.position.set((wx(x1) + wx(x2)) / 2, height, (wz(y1) + wz(y2)) / 2);
    bar.rotation.y = -Math.atan2(dz, dx);
    bar.scale.x = Math.max(Math.hypot(dx, dz), 1e-4);
  }

  let revision = -1;
  function refit(): void {
    revision = model.revision;
    const { a, c, d } = model.lengths;
    const half = d / 2;
    // The reach rings of the cutaway belong to the drawing, so they are fitted too.
    const minX = Math.min(model.bounds.minX, -half - a, half - c);
    const maxX = Math.max(model.bounds.maxX, -half + a, half + c);
    const minY = Math.min(model.bounds.minY, -a, -c);
    const maxY = Math.max(model.bounds.maxY, a, c);
    scale = Math.min(1, FIT_WIDTH / (maxX - minX + FIT_MARGIN), FIT_DEPTH / (maxY - minY + FIT_MARGIN));
    centreX = (minX + maxX) / 2;
    centreY = (minY + maxY) / 2;
    leftPost.position.x = wx(-half);
    leftPost.position.z = wz(0);
    rightPost.position.x = wx(half);
    rightPost.position.z = wz(0);
    for (const [ring, radius, cx] of [
      [crankRing, model.lengths.a, -half],
      [rockerRing, model.lengths.c, half],
    ] as const) {
      ring.geometry.dispose();
      ring.geometry = new TorusGeometry(radius * scale, 0.005, 6, 96);
      ring.position.x = wx(cx);
      ring.position.z = wz(0);
    }
  }

  const spot = new Matrix4();
  let traceRevision = -1;
  function redrawTrace(): void {
    traceRevision = model.traceRevision;
    const t = model.trace;
    for (let i = 0; i < TRACE_POINTS; i++) {
      if (t.filled[i] === 1) curve.setMatrixAt(i, spot.makeTranslation(wx(t.x[i] ?? 0), 0, wz(t.y[i] ?? 0)));
      else curve.setMatrixAt(i, hidden);
    }
    curve.instanceMatrix.needsUpdate = true;
  }

  let plateKey = "";
  function redrawPlate(): void {
    const key = `${model.grashofClass}|${model.refused}`;
    if (key === plateKey) return;
    plateKey = key;
    const cls = ctx.strings.get(`class.${model.grashofClass}`);
    plate.setText(model.refused ? `${ctx.strings.get("refused")}\n${cls}` : cls);
  }
  ctx.strings.changes.on(() => {
    plateKey = "";
    redrawPlate();
  });

  let ticks = model.ticks;
  let refusals = model.refusals;

  function sync(): void {
    if (model.revision !== revision) refit();
    const { ax, ay, cx, cy, px, py } = model.pose;
    const half = model.lengths.d / 2;
    lay(crankBar, -half, 0, ax, ay, LAYER_LOW);
    crankPin.position.set(wx(ax), LAYER_LOW + 0.03, wz(ay));
    lay(couplerBar, ax, ay, cx, cy, LAYER_HIGH);
    lay(couplerArm, ax, ay, px, py, LAYER_HIGH);
    lay(rockerBar, half, 0, cx, cy, LAYER_LOW);
    rockerPin.position.set(wx(cx), LAYER_LOW + 0.03, wz(cy));
    pen.position.x = wx(px);
    pen.position.z = wz(py);
    if (model.traceRevision !== traceRevision) redrawTrace();
    redrawPlate();
    if (model.ticks !== ticks) {
      ticks = model.ticks;
      ctx.audio.impulse(pen, { preset: "tick", pitch: 0.8 + 0.2 * Math.min(model.motorSpeed, 4) });
    }
    if (model.refusals !== refusals) {
      refusals = model.refusals;
      ctx.audio.impulse(plateMesh, { preset: "clank" });
    }
  }

  refit();
  redrawTrace();
  redrawPlate();
  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      rings.visible = on;
    },
  };
}
