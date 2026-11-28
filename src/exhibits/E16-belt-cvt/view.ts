import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Group, Mesh } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { beltPath, CENTRE_DISTANCE } from "./model";
import type { BeltCvtModel } from "./model";

const AXIS_HEIGHT = 0.5;
const BELT_WIDTH = 0.08;
const BELT_THICKNESS = 0.024;
/** Slope of the groove faces: axial distance per unit of radius. */
const GROOVE_SLOPE = 0.2;
const HUB_RADIUS = 0.04;
const SHEAVE_RADIUS = 0.3;
const SEGMENTS = 128;
const CLEATS = 8;

interface Pulley {
  readonly group: Group;
  /** Carries the marks that show the turning; the sheaves are round, so they do not need to rotate. */
  readonly spin: Group;
  readonly near: Mesh;
  readonly far: Mesh;
  readonly markNear: Mesh;
  readonly markFar: Mesh;
}

/** One pulley: two conical sheaves that slide along the shaft; the belt rides where the groove is as wide as the belt. */
function makePulley(ctx: ViewContext): Pulley {
  const { materials } = ctx;
  const height = (SHEAVE_RADIUS - HUB_RADIUS) * GROOVE_SLOPE;
  const sheave = (): Mesh => {
    const mesh = new Mesh(new CylinderGeometry(SHEAVE_RADIUS, HUB_RADIUS, height, 40), materials.get("steel"));
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  };
  const mark = (): Mesh => new Mesh(new BoxGeometry(0.03, 0.12, 0.012), materials.get("brass"));
  const group = new Group();
  const near = sheave();
  const far = sheave();
  far.rotation.x = -Math.PI / 2;
  const markNear = mark();
  const markFar = mark();
  const spin = new Group();
  spin.add(markNear, markFar);
  group.add(near, far, spin);
  return { group, spin, near, far, markNear, markFar };
}

/** Slides the sheaves so that the groove is exactly as wide as the belt at pitch radius `r`. */
function fitPulley(p: Pulley, r: number): void {
  const height = (SHEAVE_RADIUS - HUB_RADIUS) * GROOVE_SLOPE;
  const face = BELT_WIDTH / 2 - r * GROOVE_SLOPE;
  const centre = face + (HUB_RADIUS * GROOVE_SLOPE + height / 2);
  p.near.position.z = centre;
  p.far.position.z = -centre;
  p.markNear.position.set(0, 0.22, face + SHEAVE_RADIUS * GROOVE_SLOPE + 0.006);
  p.markFar.position.set(0, 0.22, -(face + SHEAVE_RADIUS * GROOVE_SLOPE + 0.006));
}

function makeBelt(ctx: ViewContext): { mesh: Mesh; rebuild(r1: number, r2: number): void } {
  const verts = SEGMENTS * 8;
  const position = new BufferAttribute(new Float32Array(verts * 3), 3);
  const normal = new BufferAttribute(new Float32Array(verts * 3), 3);
  const indices: number[] = [];
  // Per point: outer face (0,1), inner face (2,3), front side (4,5), back side (6,7). Each pair is (+z, -z) or (outer, inner).
  for (let i = 0; i < SEGMENTS; i++) {
    const j = (i + 1) % SEGMENTS;
    const a = i * 8;
    const b = j * 8;
    // Outer: normal outwards. Vertex order per point: +z at 0, -z at 1.
    indices.push(a + 1, b + 0, b + 1, a + 1, a + 0, b + 0);
    // Inner: -n.
    indices.push(a + 2, b + 3, b + 2, a + 2, a + 3, b + 3);
    // Front (+z): outer at 4, inner at 5.
    indices.push(a + 4, a + 5, b + 4, b + 4, a + 5, b + 5);
    // Back (-z): outer at 6, inner at 7.
    indices.push(a + 6, b + 6, a + 7, b + 6, b + 7, a + 7);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", position);
  geometry.setAttribute("normal", normal);
  geometry.setIndex(indices);
  const mesh = new Mesh(geometry, ctx.materials.get("wood"));
  const sample = { x: 0, y: 0, tx: 0, ty: 0 };
  const h = BELT_WIDTH / 2;
  const t = BELT_THICKNESS / 2;
  const rebuild = (r1: number, r2: number): void => {
    const path = beltPath(r1, r2);
    for (let i = 0; i < SEGMENTS; i++) {
      path.at((i / SEGMENTS) * path.length, sample);
      const nx = -sample.ty;
      const ny = sample.tx;
      const ox = sample.x + nx * t;
      const oy = sample.y + ny * t;
      const ix = sample.x - nx * t;
      const iy = sample.y - ny * t;
      const v = i * 8;
      position.setXYZ(v + 0, ox, oy, h);
      position.setXYZ(v + 1, ox, oy, -h);
      position.setXYZ(v + 2, ix, iy, h);
      position.setXYZ(v + 3, ix, iy, -h);
      position.setXYZ(v + 4, ox, oy, h);
      position.setXYZ(v + 5, ix, iy, h);
      position.setXYZ(v + 6, ox, oy, -h);
      position.setXYZ(v + 7, ix, iy, -h);
      for (let k = 0; k < 2; k++) normal.setXYZ(v + k, nx, ny, 0);
      for (let k = 2; k < 4; k++) normal.setXYZ(v + k, -nx, -ny, 0);
      for (let k = 4; k < 6; k++) normal.setXYZ(v + k, 0, 0, 1);
      for (let k = 6; k < 8; k++) normal.setXYZ(v + k, 0, 0, -1);
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
  };
  return { mesh, rebuild };
}

export function createView(ctx: ViewContext, model: BeltCvtModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();
  const half = CENTRE_DISTANCE / 2;

  const base = new Mesh(new BoxGeometry(1.74, 0.1, 0.44), materials.get("wood"));
  base.position.set(0, 0.05, 0);
  const backplate = new Mesh(new BoxGeometry(1.74, 0.9, 0.04), materials.get("wood"));
  backplate.position.set(0, 0.55, -0.16);

  const machine = new Group();
  machine.position.y = AXIS_HEIGHT;
  const drive = makePulley(ctx);
  const driven = makePulley(ctx);
  drive.group.position.x = -half;
  driven.group.position.x = half;
  const shaft = (x: number): Mesh => {
    const mesh = new Mesh(new CylinderGeometry(0.025, 0.025, 0.4, 14), materials.get("steel"));
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, 0, -0.02);
    return mesh;
  };
  const inputShaft = shaft(-half);
  const outputShaft = shaft(half);
  const belt = makeBelt(ctx);

  const cleats: Mesh[] = [];
  for (let i = 0; i < CLEATS; i++) {
    const cleat = new Mesh(new BoxGeometry(0.03, BELT_THICKNESS + 0.012, BELT_WIDTH + 0.004), materials.get("brass"));
    cleats.push(cleat);
  }
  machine.add(drive.group, driven.group, inputShaft, outputShaft, belt.mesh, ...cleats);

  // The shift screw sits under the pulleys: its nut slides to the side of the ratio and is only visible in the cutaway.
  const screw = new Group();
  screw.position.set(0, 0.17, 0);
  const rod = new Mesh(new CylinderGeometry(0.014, 0.014, 1.4, 12), materials.get("steel"));
  rod.rotation.z = Math.PI / 2;
  const nut = new Mesh(new BoxGeometry(0.1, 0.05, 0.05), materials.get("brass"));
  screw.add(rod, nut);
  screw.visible = false;

  const casing = new Mesh(new BoxGeometry(1.74, 0.88, 0.34), materials.get("glass"));
  casing.position.set(0, 0.55, 0.03);

  root.add(base, backplate, machine, screw, casing);

  ctx.part("drivePulley", drive.group);
  ctx.part("drivenPulley", driven.group);
  ctx.part("belt", belt.mesh);
  ctx.part("inputShaft", inputShaft);
  ctx.part("outputShaft", outputShaft);
  ctx.part("shiftScrew", screw);
  ctx.part("casing", casing);

  const whir = ctx.audio.loop(belt.mesh, { preset: "whir", rate: 0, gain: 0 });
  const point = { x: 0, y: 0, tx: 0, ty: 0 };
  let shownRatio = Number.NaN;
  let lastCleat = Math.floor(model.beltTravel / 0.4);

  const sync = (): void => {
    const r1 = model.driveRadius;
    const r2 = model.drivenRadius;
    if (model.ratio !== shownRatio) {
      shownRatio = model.ratio;
      fitPulley(drive, r1);
      fitPulley(driven, r2);
      belt.rebuild(r1, r2);
      nut.position.x = 0.5 * Math.log2(model.ratio);
    }
    drive.spin.rotation.z = -model.inputAngle;
    driven.spin.rotation.z = -model.outputAngle;
    const path = beltPath(r1, r2);
    for (let i = 0; i < CLEATS; i++) {
      path.at(model.beltTravel + (i * path.length) / CLEATS, point);
      const cleat = cleats[i];
      if (cleat === undefined) continue;
      cleat.position.set(point.x, point.y, 0);
      cleat.rotation.z = Math.atan2(point.ty, point.tx);
    }
    const lap = Math.floor(model.beltTravel / 0.4);
    if (lap !== lastCleat) {
      lastCleat = lap;
      ctx.audio.impulse(belt.mesh, { preset: "tick", pitch: 0.6 + 0.5 * model.ratio, gain: 0.5 });
    }
    whir.update({ rate: ctx.state.playing ? (model.inputSpeed * model.ratio) / 6 : 0, gain: ctx.state.playing ? 0.12 : 0 });
  };
  sync();

  return {
    root,
    sync,
    setCutaway(on) {
      casing.visible = !on;
      screw.visible = on;
    },
  };
}
