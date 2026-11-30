import { BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, RingGeometry, Shape } from "three";
import type { Material } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { circularRadius, deflectionOf, engagedHalfAngle, moduleOf, pitchPoint } from "./model";
import type { PitchPoint, StrainWaveModel } from "./model";
import { createRing } from "./ring";
import type { Ring, RingSpec } from "./ring";

/** Thickness of the toothed rings along the axis, in metres. */
const HEIGHT = 0.1;
/** Height of the disc plane above the plinth top. */
const DISC_Y = 0.32;
const ROLLERS = 16;
const CAM_HOLE = 0.16;
const MARK_SEGMENTS = 24;
/** The cam is a little thinner than the rings so the bearing rollers stand proud of it. */
const CAM_MARGIN = 0.015;

function ringSpecs(flexTeeth: number): { flex: RingSpec; circular: RingSpec } {
  const m = moduleOf(flexTeeth);
  const shared = { height: HEIGHT, rootHalf: 0.3, tipHalf: 0.15 };
  return {
    flex: { ...shared, teeth: flexTeeth, root: -0.9 * m, tip: 0.8 * m, plain: -1.8 * m, teethOutward: true },
    circular: { ...shared, teeth: flexTeeth + 2, root: 0.9 * m, tip: -0.8 * m, plain: 2.4 * m, teethOutward: false },
  };
}

/** A cylinder whose axis is the disc's z axis. */
function rod(radius: number, length: number, material: Material, segments = 20, openEnded = false): Mesh {
  const geometry = new CylinderGeometry(radius, radius, length, segments, 1, openEnded);
  geometry.rotateX(Math.PI / 2);
  return new Mesh(geometry, material);
}

function box(x: number, y: number, z: number, material: Material): Mesh {
  return new Mesh(new BoxGeometry(x, y, z), material);
}

/** The wave generator's plate: an ellipse-like cam whose rim runs parallel to the flex spline's pitch line, inside the bearing. */
function camGeometry(flexTeeth: number): BufferGeometry {
  const m = moduleOf(flexTeeth);
  const w0 = deflectionOf(flexTeeth);
  const inset = 1.8 * m + 1.4 * m;
  const p: PitchPoint = { x: 0, y: 0, nx: 0, ny: 0 };
  const outline = new Shape();
  const steps = 180;
  for (let i = 0; i < steps; i++) {
    pitchPoint(w0, (i / steps) * 2 * Math.PI, 0, p);
    const x = p.x - p.nx * inset;
    const y = p.y - p.ny * inset;
    if (i === 0) outline.moveTo(x, y);
    else outline.lineTo(x, y);
  }
  outline.closePath();
  const hole = new Shape();
  hole.absarc(0, 0, CAM_HOLE, 0, 2 * Math.PI, false);
  outline.holes.push(hole);
  const geometry = new ExtrudeGeometry(outline, { depth: HEIGHT - 2 * CAM_MARGIN, bevelEnabled: false, curveSegments: 48 });
  geometry.translate(0, 0, CAM_MARGIN);
  return geometry;
}

/** Two brass arcs beside the circular spline that mark where the teeth are in mesh; they follow the wave generator's major axis. */
function markGeometry(flexTeeth: number): BufferGeometry {
  const m = moduleOf(flexTeeth);
  const rc = circularRadius(flexTeeth);
  const half = engagedHalfAngle(flexTeeth);
  return new RingGeometry(rc + 2.7 * m, rc + 3.8 * m, MARK_SEGMENTS, 1, -half, 2 * half);
}

export function createView(ctx: ViewContext, model: StrainWaveModel): ExhibitView {
  const { materials } = ctx;
  const steel = materials.get("steel");
  const brass = materials.get("brass");
  const wood = materials.get("wood");
  const glass = materials.get("glass");

  const root = new Group();
  // The mechanism is built in a plane with its axis along z; turned so that z is up.
  const disc = new Group();
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = DISC_Y;

  // Base: a plate, a motor, the track the circular spline rests on; the glass housing round the drive shaft stands apart.
  const baseTop = -DISC_Y + 0.06;
  const base = new Group();
  const plate = box(1.2, 1.2, 0.06, wood);
  plate.position.z = baseTop - 0.03;
  const motor = rod(0.1, 0.1, brass, 32);
  motor.position.z = baseTop + 0.05;
  const trackShape = new Shape();
  trackShape.absarc(0, 0, 0.38, 0, 2 * Math.PI, false);
  const trackHole = new Shape();
  trackHole.absarc(0, 0, 0.32, 0, 2 * Math.PI, true);
  trackShape.holes.push(trackHole);
  const track = new Mesh(new ExtrudeGeometry(trackShape, { depth: 0.04, bevelEnabled: false, curveSegments: 64 }), steel);
  track.position.z = -0.04;
  base.add(plate, motor, track);
  const housing = rod(0.4, -baseTop - 0.04, glass, 48, true);
  housing.position.z = (baseTop - 0.04) / 2;

  // Flange: the bottom of the flex spline's cup, carrying the output.
  const flange = new Group();
  const flangeDisc = rod(0.31, 0.04, steel, 48);
  flangeDisc.position.z = -0.02;
  flange.add(flangeDisc);
  for (let i = 0; i < 6; i++) {
    const bolt = rod(0.012, 0.012, brass, 10);
    const a = (i / 6) * 2 * Math.PI;
    bolt.position.set(0.12 * Math.cos(a), 0.12 * Math.sin(a), 0.006);
    flange.add(bolt);
  }

  // Input side: the shaft with its key, and the wave generator turning with it.
  const spin = new Group();
  const shaftGroup = new Group();
  const shaft = rod(0.035, 0.3, steel);
  shaft.position.z = -0.01;
  const hub = rod(0.06, 0.04, steel, 24);
  hub.position.z = 0.05;
  const spokeA = box(2 * CAM_HOLE, 0.03, 0.03, steel);
  spokeA.position.z = 0.05;
  const spokeB = box(0.03, 2 * CAM_HOLE, 0.03, steel);
  spokeB.position.z = 0.05;
  const key = box(0.16, 0.02, 0.02, brass);
  key.position.z = 0.13;
  shaftGroup.add(shaft, hub, spokeA, spokeB, key);
  const camGroup = new Group();
  const cam = new Mesh(camGeometry(model.flexTeeth), wood);
  const camMark = rod(0.012, 0.01, brass, 12);
  camMark.position.set(0.2, 0, HEIGHT - CAM_MARGIN + 0.005);
  camGroup.add(cam, camMark);
  const marks = new Group();
  const markMesh = new Mesh(markGeometry(model.flexTeeth), brass);
  const markFar = new Mesh(markMesh.geometry, brass);
  markFar.rotation.z = Math.PI;
  markMesh.position.z = HEIGHT + 0.004;
  markFar.position.z = HEIGHT + 0.004;
  marks.add(markMesh, markFar);
  marks.visible = false;
  spin.add(shaftGroup, camGroup, marks);

  // Bearing: rollers between the wave generator and the flex spline.
  const bearing = new Group();
  const rollers: Mesh[] = [];
  const rollerGeometry = new CylinderGeometry(1, 1, 1, 14);
  rollerGeometry.rotateX(Math.PI / 2);
  for (let i = 0; i < ROLLERS; i++) {
    const roller = new Mesh(rollerGeometry, steel);
    rollers.push(roller);
    bearing.add(roller);
  }

  // The two toothed splines.
  let specs = ringSpecs(model.flexTeeth);
  let flexRing: Ring = createRing(specs.flex);
  let circularRing: Ring = createRing(specs.circular);
  const flexMesh = new Mesh(flexRing.geometry, steel);
  const flexMark = rod(0.004, 0.006, brass, 10);
  const flexGroup = new Group();
  flexGroup.add(flexMesh, flexMark);
  const circularMesh = new Mesh(circularRing.geometry, brass);
  const circularMark = rod(0.012, 0.006, steel, 12);
  const circularGroup = new Group();
  circularGroup.add(circularMesh, circularMark);

  disc.add(base, housing, flange, spin, bearing, flexGroup, circularGroup);
  root.add(disc);

  ctx.part("base", base);
  ctx.part("flexSpline", flexGroup);
  ctx.part("circularSpline", circularGroup);
  ctx.part("waveGenerator", camGroup);
  ctx.part("bearing", bearing);
  ctx.part("inputShaft", shaftGroup);
  ctx.part("cupFlange", flange);
  ctx.part("housing", housing);

  const whir = ctx.audio.loop(shaftGroup, { preset: "whir", rate: 0, gain: 0 });
  const point: PitchPoint = { x: 0, y: 0, nx: 0, ny: 0 };
  let shownTeeth = -1;
  let shownAngle = Number.NaN;
  let lastTooth = 0;

  /** Everything whose shape depends on the number of teeth. */
  const rebuild = (): void => {
    const n = model.flexTeeth;
    const m = moduleOf(n);
    specs = ringSpecs(n);
    flexRing.geometry.dispose();
    circularRing.geometry.dispose();
    flexRing = createRing(specs.flex);
    circularRing = createRing(specs.circular);
    flexMesh.geometry = flexRing.geometry;
    circularMesh.geometry = circularRing.geometry;
    const rc = circularRadius(n);
    const pitch = (2 * Math.PI) / (n + 2);
    circularRing.update((alpha, out) => {
      out.x = rc * Math.cos(alpha);
      out.y = rc * Math.sin(alpha);
      out.nx = Math.cos(alpha);
      out.ny = Math.sin(alpha);
    }, pitch / 2);
    circularMark.position.set(rc + 1.9 * m, 0, HEIGHT + 0.003);
    flexMark.scale.set(m * 0.35 / 0.004, m * 0.35 / 0.004, 1);
    cam.geometry.dispose();
    cam.geometry = camGeometry(n);
    const old = markMesh.geometry;
    markMesh.geometry = markGeometry(n);
    markFar.geometry = markMesh.geometry;
    old.dispose();
    for (const roller of rollers) roller.scale.set(0.7 * m, 0.7 * m, 0.8 * HEIGHT);
    shownTeeth = n;
    shownAngle = Number.NaN;
    lastTooth = Math.floor(Math.abs(model.outputTeeth));
  };

  const sync = (): void => {
    if (model.flexTeeth !== shownTeeth) rebuild();
    const n = model.flexTeeth;
    const theta = model.inputAngle;
    const flexAngle = model.flexAngle;
    const w0 = deflectionOf(n);
    const m = moduleOf(n);
    if (theta !== shownAngle || model.circularAngle !== circularGroup.rotation.z) {
      shownAngle = theta;
      spin.rotation.z = theta;
      circularGroup.rotation.z = model.circularAngle;
      flexRing.update((alpha, out) => {
        pitchPoint(w0, alpha, theta, out);
      }, flexAngle);
      const cage = (theta + flexAngle) / 2;
      for (let i = 0; i < ROLLERS; i++) {
        pitchPoint(w0, cage + (i / ROLLERS) * 2 * Math.PI, theta, point);
        const offset = -1.8 * m - 0.7 * m;
        (rollers[i] as Mesh).position.set(point.x + point.nx * offset, point.y + point.ny * offset, HEIGHT / 2);
      }
      pitchPoint(w0, flexAngle, theta, point);
      flexMark.position.set(point.x - point.nx * 1.35 * m, point.y - point.ny * 1.35 * m, HEIGHT + 0.003);
    }
    flange.rotation.z = flexAngle;
    const tooth = Math.floor(Math.abs(model.outputTeeth));
    if (tooth !== lastTooth) {
      lastTooth = tooth;
      ctx.audio.impulse(flexGroup, { preset: "tick", pitch: 0.7 + model.inputSpeed / 24, gain: 0.45 });
    }
    whir.update({ rate: ctx.state.playing ? model.inputSpeed / 6 : 0, gain: ctx.state.playing ? 0.1 : 0 });
  };
  sync();

  return {
    root,
    sync,
    setCutaway(on) {
      housing.visible = !on;
      marks.visible = on;
    },
  };
}
