import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, RingGeometry, SphereGeometry, Vector3 } from "three";
import type { Material } from "three";
import { LivePlot } from "../../lib/parts";
import type { ExhibitView, ViewContext } from "../types";
import { CURVE_BINS } from "./model";
import type { UniversalJointModel } from "./model";

const BOARD = 1.7;
const BOARD_THICKNESS = 0.04;
/** Height of every shaft axis above the plinth top. */
const AXIS = 0.3;
const SHAFT_RADIUS = 0.028;
/** A fork: its crossbar is this far from the joint centre, and its arms stand this far either side of the centre line. */
const YOKE = 0.1;
const ARM = 0.055;
const PIN_RADIUS = 0.012;
const DIAL_RADIUS = 0.075;
const HALF_PI = Math.PI / 2;

const SINGLE_CENTRE = new Vector3(-0.3, AXIS, -0.45);
const SINGLE_OUT_LENGTH = 0.55;
const INPUT_LENGTH = 0.5;
const DOUBLE_CENTRE = new Vector3(-0.3, AXIS, 0.3);
const MIDDLE_LENGTH = 0.5;
const DOUBLE_OUT_LENGTH = 0.45;
/** How far a shaft reaches past its dial, to rest on its end post. */
const SHAFT_TIP = 0.06;

const UP = new Vector3(0, 1, 0);

/** A cylinder along x from x0 to x1. */
function shaftMesh(x0: number, x1: number, radius: number, material: Material): Mesh {
  const mesh = new Mesh(new CylinderGeometry(radius, radius, x1 - x0, 20).rotateZ(HALF_PI).translate((x0 + x1) / 2, 0, 0), material);
  return mesh;
}

/** A fork with its crossbar at `side × YOKE` from the joint centre and arms reaching the centre, local y being the line of its pins. */
function forkMesh(side: 1 | -1, material: Material): Group {
  const fork = new Group();
  const bar = new Mesh(new BoxGeometry(0.03, 2 * ARM + 0.04, 0.05), material);
  bar.position.x = side * YOKE;
  fork.add(bar);
  for (const y of [-ARM - 0.01, ARM + 0.01]) {
    const arm = new Mesh(new BoxGeometry(YOKE + 0.02, 0.02, 0.045), material);
    arm.position.set((side * (YOKE - 0.02)) / 2, y, 0);
    fork.add(arm);
  }
  return fork;
}

/** A disc on a shaft with one brass mark on its rim, so the turning of the shaft can be seen. */
function dialMesh(x: number, steel: Material, brass: Material): Group {
  const dial = new Group();
  const disc = new Mesh(new CylinderGeometry(DIAL_RADIUS, DIAL_RADIUS, 0.016, 28).rotateZ(HALF_PI), steel);
  const mark = new Mesh(new BoxGeometry(0.02, 0.026, 0.026), brass);
  mark.position.y = DIAL_RADIUS - 0.004;
  dial.add(disc, mark);
  dial.position.x = x;
  return dial;
}

interface Joint {
  /** The joint centre; x runs along the input shaft. */
  readonly group: Group;
  /** Parts that turn with the input shaft and with the output shaft. */
  readonly inBody: Group;
  readonly outBody: Group;
  readonly inYoke: Group;
  readonly outYoke: Group;
  readonly outFrame: Group;
  readonly armA: Mesh;
  readonly armB: Mesh;
  readonly boot: Mesh;
  /** Poses the joint: the input shaft and output shaft angles, the fork offset on the output shaft, and the bend (radians, signed). */
  pose(inAngle: number, outAngle: number, outYokeOffset: number, bend: number): void;
}

function createJoint(steel: Material, brass: Material, glass: Material): Joint {
  const group = new Group();
  const inBody = new Group();
  const inYoke = forkMesh(-1, brass);
  inBody.add(inYoke);
  const outFrame = new Group();
  const outBody = new Group();
  const outYoke = forkMesh(1, brass);
  outBody.add(outYoke);
  outFrame.add(outBody);
  const armGeometry = new CylinderGeometry(PIN_RADIUS, PIN_RADIUS, 2 * ARM + 0.02, 12);
  const armA = new Mesh(armGeometry, steel);
  const armB = new Mesh(armGeometry, steel);
  const hub = new Mesh(new SphereGeometry(0.026, 14, 10), steel);
  const boot = new Mesh(new SphereGeometry(0.15, 24, 16), glass);
  group.add(inBody, outFrame, armA, armB, hub, boot);

  const u1 = new Vector3();
  const u2 = new Vector3();
  const axis = new Vector3();
  return {
    group,
    inBody,
    outBody,
    inYoke,
    outYoke,
    outFrame,
    armA,
    armB,
    boot,
    pose(inAngle, outAngle, outYokeOffset, bend) {
      inBody.rotation.x = inAngle;
      outFrame.rotation.y = -bend;
      outBody.rotation.x = outAngle;
      outYoke.rotation.x = outYokeOffset;
      // The cross: one pair of pins along the input fork's line, the other perpendicular to it and to the output shaft.
      u1.set(0, Math.cos(inAngle), Math.sin(inAngle));
      axis.set(Math.cos(bend), 0, Math.sin(bend));
      u2.crossVectors(axis, u1).normalize();
      armA.quaternion.setFromUnitVectors(UP, u1);
      armB.quaternion.setFromUnitVectors(UP, u2);
    },
  };
}

export function createView(ctx: ViewContext, model: UniversalJointModel): ExhibitView {
  const brass = ctx.materials.get("brass");
  const steel = ctx.materials.get("steel");
  const wood = ctx.materials.get("wood");
  const glass = ctx.materials.get("glass");
  const root = new Group();

  const board = new Mesh(new BoxGeometry(BOARD, BOARD_THICKNESS, BOARD), wood);
  board.position.y = BOARD_THICKNESS / 2;
  const bearings = new Group();
  const bearingGeometry = new BoxGeometry(0.1, AXIS - SHAFT_RADIUS - BOARD_THICKNESS, 0.1);
  for (const [x, z] of [
    [SINGLE_CENTRE.x - INPUT_LENGTH + 0.12, SINGLE_CENTRE.z],
    [DOUBLE_CENTRE.x - INPUT_LENGTH + 0.12, DOUBLE_CENTRE.z],
  ] as const) {
    const block = new Mesh(bearingGeometry, steel);
    block.position.set(x, BOARD_THICKNESS + bearingGeometry.parameters.height / 2, z);
    bearings.add(block);
  }
  const postHeight = AXIS - SHAFT_RADIUS - BOARD_THICKNESS;
  const posts = [0, 1].map(() => {
    const post = new Mesh(new CylinderGeometry(0.02, 0.02, postHeight, 12), steel);
    post.position.y = BOARD_THICKNESS + postHeight / 2;
    bearings.add(post);
    return post;
  });

  // Single joint: input shaft, one joint, output shaft.
  const single = createJoint(steel, brass, glass);
  single.group.position.copy(SINGLE_CENTRE);
  const singleInput = shaftMesh(-INPUT_LENGTH, -YOKE, SHAFT_RADIUS, steel);
  const singleInDial = dialMesh(-INPUT_LENGTH + 0.02, steel, brass);
  single.inBody.add(singleInput, singleInDial);
  const singleOutput = shaftMesh(YOKE, SINGLE_OUT_LENGTH + SHAFT_TIP, SHAFT_RADIUS, steel);
  const singleOutDial = dialMesh(SINGLE_OUT_LENGTH - 0.02, steel, brass);
  single.outBody.add(singleOutput, singleOutDial);

  // Double joint: input shaft, first joint, middle shaft, second joint (bent back by the same angle), output shaft.
  const first = createJoint(steel, brass, glass);
  first.group.position.copy(DOUBLE_CENTRE);
  const doubleInput = shaftMesh(-INPUT_LENGTH, -YOKE, SHAFT_RADIUS, steel);
  const doubleInDial = dialMesh(-INPUT_LENGTH + 0.02, steel, brass);
  first.inBody.add(doubleInput, doubleInDial);
  const middle = shaftMesh(YOKE, MIDDLE_LENGTH - YOKE, SHAFT_RADIUS, steel);
  first.outBody.add(middle);
  const second = createJoint(steel, brass, glass);
  second.group.position.x = MIDDLE_LENGTH;
  first.outFrame.add(second.group);
  const doubleOutput = shaftMesh(YOKE, DOUBLE_OUT_LENGTH + SHAFT_TIP, SHAFT_RADIUS, steel);
  const doubleOutDial = dialMesh(DOUBLE_OUT_LENGTH - 0.02, steel, brass);
  second.outBody.add(doubleOutput, doubleOutDial);
  const joints = [single, first, second];

  // Guides for the cutaway: the axes of each shaft laid on the board, and a ring around each joint.
  const guides = new Group();
  guides.visible = false;
  const guideLines = [0, 1, 2, 3, 4].map(() => new Mesh(new BoxGeometry(1, 0.004, 0.008), brass));
  const guideRings = joints.map(() => new Mesh(new RingGeometry(0.155, 0.165, 40).rotateX(-HALF_PI), brass));
  guides.add(...guideLines, ...guideRings);
  for (const ring of guideRings) ring.position.y = BOARD_THICKNESS + 0.003;

  // The plot of output speed over input angle, standing at the back.
  const plot = new LivePlot({ width: 640, height: 400, y: [0.6, 1.5], x: [0, 360], capacity: CURVE_BINS + 8, markers: true });
  const plotMesh = new Mesh(new PlaneGeometry(1.2, 0.75), new MeshBasicMaterial({ map: plot.texture, toneMapped: false }));
  plotMesh.position.set(0, 0.86, -0.8);
  plotMesh.rotation.x = -0.12;
  const plotLegs = [-0.55, 0.55].map((x) => {
    const leg = new Mesh(new CylinderGeometry(0.014, 0.014, 0.6, 10), steel);
    leg.position.set(x, BOARD_THICKNESS + 0.3, -0.82);
    return leg;
  });

  root.add(board, bearings, single.group, first.group, guides, plotMesh, ...plotLegs);
  ctx.part("base", board);
  ctx.part("base", bearings);
  ctx.part("inputShaft", singleInput);
  ctx.part("inputShaft", doubleInput);
  ctx.part("intermediateShaft", middle);
  ctx.part("outputShaft", singleOutput);
  ctx.part("outputShaft", doubleOutput);
  for (const joint of joints) {
    ctx.part("yokes", joint.inYoke);
    ctx.part("yokes", joint.outYoke);
    ctx.part("cross", joint.armA);
    ctx.part("cross", joint.armB);
    ctx.part("boots", joint.boot);
  }
  for (const dial of [singleInDial, singleOutDial, doubleInDial, doubleOutDial]) ctx.part("dial", dial);
  ctx.part("speedPlot", plotMesh);
  ctx.part("bendGuide", guides);
  for (const leg of plotLegs) ctx.part("base", leg);

  single.inYoke.name = "yoke-in-single";
  single.outYoke.name = "yoke-out-single";
  first.inYoke.name = "yoke-in-first";
  first.outYoke.name = "yoke-out-first";
  second.inYoke.name = "yoke-in-second";
  second.outYoke.name = "yoke-out-second";

  const buildSeries = (): void => {
    plot.series.length = 0;
    plot.addSeries(ctx.strings.get("plot.single"), "#ffb347");
    plot.addSeries(ctx.strings.get("plot.double"), "#6fd3ff");
    plot.addSeries("", "#ffffff", 2);
    plot.addSeries("", "#ffffff", 2);
  };
  buildSeries();
  const label = (): void => {
    plot.layout.title = ctx.strings.get("plot.title");
    plot.layout.xLabel = ctx.strings.get("plot.x");
    plot.layout.yLabel = ctx.strings.get("plot.y");
  };
  label();

  const degrees: number[] = [];
  const singleValues: number[] = [];
  const doubleValues: number[] = [];
  for (let i = 0; i < CURVE_BINS; i++) {
    degrees.push(((i + 0.5) * 360) / CURVE_BINS);
    singleValues.push(NaN);
    doubleValues.push(NaN);
  }
  let curveRevision = -1;
  function redrawPlot(): void {
    curveRevision = model.curveRevision;
    const { single: s, double: d, filled } = model.curve;
    for (let i = 0; i < CURVE_BINS; i++) {
      singleValues[i] = filled[i] === 1 ? (s[i] as number) : NaN;
      doubleValues[i] = filled[i] === 1 ? (d[i] as number) : NaN;
    }
    plot.series[0]?.replace(degrees, singleValues);
    plot.series[1]?.replace(degrees, doubleValues);
    const now = (model.inputAngle * 180) / Math.PI;
    plot.series[2]?.replace([now], [model.metrics.singleSpeedRatio as number]);
    plot.series[3]?.replace([now], [model.metrics.doubleSpeedRatio as number]);
    plot.draw();
  }
  ctx.strings.changes.on(() => {
    buildSeries();
    label();
    redrawPlot();
  });

  const point = new Vector3();
  function layLine(line: Mesh, from: Vector3, to: Vector3): void {
    line.position.set((from.x + to.x) / 2, BOARD_THICKNESS + 0.004, (from.z + to.z) / 2);
    line.rotation.y = -Math.atan2(to.z - from.z, to.x - from.x);
    line.scale.x = Math.max(from.distanceTo(to), 1e-4);
  }

  const middleEnd = new Vector3();
  const quarters = { ...model.quarters };

  function sync(): void {
    const { bend } = model;
    const offset = model.phaseOffset;
    const middleIn = model.middleAngle + HALF_PI + offset;
    single.pose(model.inputTotal, model.singleAngle, -HALF_PI, bend);
    first.pose(model.inputTotal, model.middleAngle, -HALF_PI, bend);
    second.pose(middleIn, model.doubleAngle, offset, -bend);
    // The free ends of the two output shafts rest on posts that follow them as the bend changes.
    const direction = point.set(Math.cos(bend), 0, Math.sin(bend));
    const singleEnd = direction.clone().multiplyScalar(SINGLE_OUT_LENGTH).add(SINGLE_CENTRE);
    middleEnd.copy(direction).multiplyScalar(MIDDLE_LENGTH).add(DOUBLE_CENTRE);
    const doubleEnd = middleEnd.clone();
    doubleEnd.x += DOUBLE_OUT_LENGTH;
    posts[0]?.position.set(singleEnd.x + direction.x * (SHAFT_TIP / 2 + 0.01), posts[0].position.y, singleEnd.z + direction.z * (SHAFT_TIP / 2 + 0.01));
    posts[1]?.position.set(doubleEnd.x + SHAFT_TIP / 2 + 0.01, posts[1].position.y, doubleEnd.z);

    if (guides.visible) {
      const sInEnd = new Vector3(SINGLE_CENTRE.x - INPUT_LENGTH, 0, SINGLE_CENTRE.z);
      layLine(guideLines[0] as Mesh, sInEnd, new Vector3(SINGLE_CENTRE.x, 0, SINGLE_CENTRE.z));
      layLine(guideLines[1] as Mesh, new Vector3(SINGLE_CENTRE.x, 0, SINGLE_CENTRE.z), new Vector3(singleEnd.x, 0, singleEnd.z));
      layLine(guideLines[2] as Mesh, new Vector3(DOUBLE_CENTRE.x - INPUT_LENGTH, 0, DOUBLE_CENTRE.z), new Vector3(DOUBLE_CENTRE.x, 0, DOUBLE_CENTRE.z));
      layLine(guideLines[3] as Mesh, new Vector3(DOUBLE_CENTRE.x, 0, DOUBLE_CENTRE.z), new Vector3(middleEnd.x, 0, middleEnd.z));
      layLine(guideLines[4] as Mesh, new Vector3(middleEnd.x, 0, middleEnd.z), new Vector3(doubleEnd.x, 0, doubleEnd.z));
      guideRings[0]?.position.set(SINGLE_CENTRE.x, BOARD_THICKNESS + 0.003, SINGLE_CENTRE.z);
      guideRings[1]?.position.set(DOUBLE_CENTRE.x, BOARD_THICKNESS + 0.003, DOUBLE_CENTRE.z);
      guideRings[2]?.position.set(middleEnd.x, BOARD_THICKNESS + 0.003, middleEnd.z);
    }
    if (model.curveRevision !== curveRevision) redrawPlot();

    // One tick each time a shaft passes a quarter turn: the single joint's output ticks unevenly, the double joint's evenly.
    const { input, single: s, double: d } = model.quarters;
    if (input > quarters.input) ctx.audio.impulse(singleInDial, { preset: "tick", pitch: 0.9, gain: 0.6 });
    if (s > quarters.single) ctx.audio.impulse(singleOutDial, { preset: "tick", pitch: 1.4, gain: 0.6 });
    if (d > quarters.double) ctx.audio.impulse(doubleOutDial, { preset: "tick", pitch: 1.1, gain: 0.6 });
    quarters.input = input;
    quarters.single = s;
    quarters.double = d;
  }

  redrawPlot();
  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      for (const joint of joints) joint.boot.visible = !on;
      guides.visible = on;
      if (on) sync();
    },
  };
}
