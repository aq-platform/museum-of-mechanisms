import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Shape, TorusGeometry, Vector2, Vector3 } from "three";
import type { Material } from "three";
import { createTextTexture } from "../../core/text-texture";
import { Gear, centerDistance, createRod, gearDimensions, meshedAngle } from "../../lib/parts";
import type { GearSpec } from "../../lib/parts";
import type { ExhibitView, ViewContext } from "../types";
import { WHEELS } from "./model";
import type { GoingTrainModel } from "./model";

const TAU = Math.PI * 2;
const deg = (d: number): number => (d * Math.PI) / 180;

const BOARD_TOP = 0.04;
const FACE = 0.016;
/** Heights of the gear layers. A small pinion always sits above the large wheel it shares an arbor with, so every mesh can be seen. */
const LAYER = { escape: 0.065, first: 0.1, second: 0.14, third: 0.185, fourth: 0.23 } as const;
const CRYSTAL_Y = 0.252;
const HOUR_HAND_Y = 0.27;
const MINUTE_HAND_Y = 0.3;
const SECONDS_HAND_Y = 0.262;

/** Positions on the board, metres: x across the hall, z along it. */
interface Spot {
  x: number;
  z: number;
}
const CENTRE: Spot = { x: -0.2, z: -0.1 };
const THIRD: Spot = { x: CENTRE.x + centerDistance(WHEELS.thirdPinion, WHEELS.centreWheel), z: CENTRE.z };
const SECONDS_BEARING = deg(60);
const SECONDS: Spot = polar(THIRD, centerDistance(WHEELS.fourthPinion, WHEELS.thirdWheel), SECONDS_BEARING);
const STUD: Spot = polar(CENTRE, centerDistance(WHEELS.cannonPinion, WHEELS.studWheel), deg(-90));

function polar(from: Spot, distance: number, bearing: number): Spot {
  return { x: from.x + distance * Math.cos(bearing), z: from.z + distance * Math.sin(bearing) };
}

/** Angle, in a gear's own frame (counter-clockwise seen from above), of the direction from one spot to another. */
const axis = (from: Spot, to: Spot): number => Math.atan2(-(to.z - from.z), to.x - from.x);

const RING_INNER = 0.5;
const RING_OUTER = 0.55;
const SUBDIAL_INNER = 0.15;
const SUBDIAL_OUTER = 0.17;

export function createView(ctx: ViewContext, model: GoingTrainModel): ExhibitView {
  const brass = ctx.materials.get("brass");
  const steel = ctx.materials.get("steel");
  const wood = ctx.materials.get("wood");
  const glass = ctx.materials.get("glass");
  const root = new Group();

  /** A gear lying flat, axis up, at a spot and a height; the returned `gear` turns about its own axis. */
  function flatGear(spec: GearSpec, material: Material, spot: Spot, y: number, bore = 0): { gear: Gear; holder: Group } {
    const gear = new Gear(spec, material, { thickness: FACE, bore });
    const holder = new Group();
    holder.position.set(spot.x, y, spot.z);
    holder.rotation.x = -Math.PI / 2;
    holder.add(gear.mesh);
    return { gear, holder };
  }

  function arbor(spot: Spot, y0: number, y1: number, radius = 0.01): Mesh {
    return createRod(new Vector3(spot.x, y0, spot.z), new Vector3(spot.x, y1, spot.z), radius, steel);
  }

  // The plate, the dial rings and their ticks.
  const plate = new Group();
  const board = new Mesh(new BoxGeometry(1.6, BOARD_TOP, 1.35), wood);
  board.position.set(-0.05, BOARD_TOP / 2, -0.125);
  plate.add(board);

  function ring(spot: Spot, inner: number, outer: number): Mesh {
    const shape = new Shape();
    shape.absarc(0, 0, outer, 0, TAU, false);
    const hole = new Shape();
    hole.absarc(0, 0, inner, 0, TAU, true);
    shape.holes.push(hole);
    const m = new Mesh(new ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: false }), brass);
    m.rotation.x = -Math.PI / 2;
    m.position.set(spot.x, BOARD_TOP, spot.z);
    return m;
  }

  function ticks(spot: Spot, radius: number, size: number, hourEvery: number): InstancedMesh {
    const count = 60;
    const mesh = new InstancedMesh(new BoxGeometry(size, 0.004, size * 0.2).translate(0, BOARD_TOP + 0.008, 0), steel, count);
    const m = new Matrix4();
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU;
      const big = i % hourEvery === 0;
      q.setFromAxisAngle(up, Math.PI / 2 - a);
      m.compose(
        new Vector3(spot.x + radius * Math.sin(a), 0, spot.z - radius * Math.cos(a)),
        q,
        new Vector3(big ? 1.6 : 1, 1, big ? 2.2 : 1),
      );
      mesh.setMatrixAt(i, m);
    }
    mesh.frustumCulled = false;
    return mesh;
  }

  plate.add(
    ring(CENTRE, RING_INNER, RING_OUTER),
    ticks(CENTRE, (RING_INNER + RING_OUTER) / 2, 0.035, 5),
    ring(SECONDS, SUBDIAL_INNER, SUBDIAL_OUTER),
    ticks(SECONDS, (SUBDIAL_INNER + SUBDIAL_OUTER) / 2, 0.016, 5),
  );

  // Seconds arbor: the fourth pinion above the escape wheel, and the anchor.
  const escapement = new Group();
  const fourth = flatGear(WHEELS.fourthPinion, steel, SECONDS, LAYER.first);
  const escapeRoot = 0.058;
  const escapeTip = 0.075;
  const escapePitch = TAU / WHEELS.escape.teeth;
  const escapePoints: Vector2[] = [];
  for (let i = 0; i < WHEELS.escape.teeth; i++) {
    const a = i * escapePitch;
    const tipAngle = a + 0.85 * escapePitch;
    escapePoints.push(
      new Vector2(escapeRoot * Math.cos(a), escapeRoot * Math.sin(a)),
      new Vector2(escapeTip * Math.cos(tipAngle), escapeTip * Math.sin(tipAngle)),
      new Vector2(escapeRoot * Math.cos(tipAngle), escapeRoot * Math.sin(tipAngle)),
    );
  }
  const escapeShape = new Shape(escapePoints);
  const escapeHolder = new Group();
  escapeHolder.position.set(SECONDS.x, LAYER.escape, SECONDS.z);
  escapeHolder.rotation.x = -Math.PI / 2;
  const escapeMesh = new Mesh(new ExtrudeGeometry(escapeShape, { depth: FACE * 0.75, bevelEnabled: false }).translate(0, 0, -FACE * 0.375), brass);
  escapeHolder.add(escapeMesh);

  const anchor = new Group();
  const pivot = polar(SECONDS, 0.13, SECONDS_BEARING);
  anchor.position.set(pivot.x, LAYER.escape, pivot.z);
  const palletA = new Vector3(-0.07, 0, 0.055);
  const palletB = new Vector3(-0.07, 0, -0.055);
  const palletGeometry = new BoxGeometry(0.018, 0.012, 0.008);
  for (const p of [palletA, palletB]) {
    const pallet = new Mesh(palletGeometry, steel);
    pallet.position.copy(p);
    anchor.add(pallet, createRod(p, new Vector3(0, 0, 0), 0.004, steel));
  }
  const pivotPin = createRod(new Vector3(0, -0.02, 0), new Vector3(0, 0.012, 0), 0.008, steel);
  anchor.add(pivotPin);
  const anchorFrame = new Group();
  anchorFrame.position.copy(anchor.position);
  anchor.position.set(0, 0, 0);
  anchorFrame.add(anchor);
  escapement.add(arbor(SECONDS, BOARD_TOP, LAYER.first + FACE / 2 - 0.001), fourth.holder, escapeHolder, anchorFrame);

  // Third arbor: the third wheel low, its pinion above.
  const thirdPart = new Group();
  const thirdWheel = flatGear(WHEELS.thirdWheel, brass, THIRD, LAYER.first, 0.02);
  const thirdPinion = flatGear(WHEELS.thirdPinion, steel, THIRD, LAYER.second);
  thirdPart.add(arbor(THIRD, BOARD_TOP, LAYER.second + FACE / 2 - 0.001), thirdWheel.holder, thirdPinion.holder);

  // Centre arbor: the centre wheel, the cannon pinion above it and the minute hand's shaft.
  const centrePart = new Group();
  const centreWheel = flatGear(WHEELS.centreWheel, brass, CENTRE, LAYER.second, 0.02);
  const cannon = flatGear(WHEELS.cannonPinion, steel, CENTRE, LAYER.third);
  centrePart.add(arbor(CENTRE, BOARD_TOP, MINUTE_HAND_Y), centreWheel.holder, cannon.holder);

  // Motion work: the stud carries a wheel and a pinion; the hour wheel is a ring so the cannon pinion shows through it.
  const motionWork = new Group();
  const studWheel = flatGear(WHEELS.studWheel, brass, STUD, LAYER.third);
  const studPinion = flatGear(WHEELS.studPinion, steel, STUD, LAYER.fourth);
  const hourBore = 0.11;
  const hourWheel = flatGear(WHEELS.hourWheel, brass, CENTRE, LAYER.fourth, hourBore);
  const spokeGeometry = new BoxGeometry(hourBore, 0.012, FACE * 0.6).translate(hourBore / 2 - 0.004, 0, 0);
  for (let i = 0; i < 4; i++) {
    const spoke = new Mesh(spokeGeometry, brass);
    spoke.rotation.z = (i * Math.PI) / 2;
    hourWheel.gear.mesh.add(spoke);
  }
  const hourHub = new Mesh(new CylinderGeometry(0.026, 0.026, 0.04, 20), brass);
  hourHub.rotation.x = Math.PI / 2;
  hourHub.position.z = 0.012;
  hourWheel.gear.mesh.add(hourHub);
  motionWork.add(arbor(STUD, BOARD_TOP, LAYER.fourth + FACE / 2 - 0.001), studWheel.holder, studPinion.holder, hourWheel.holder);

  // Hands.
  function hand(length: number, tail: number, width: number, y: number, material: Material, spade: boolean): Group {
    const group = new Group();
    const bar = new Mesh(new BoxGeometry(length + tail, 0.005, width).translate((length - tail) / 2, 0, 0), material);
    group.add(bar);
    if (spade) {
      const blade = new Mesh(new BoxGeometry(width * 3.2, 0.005, width * 3.2), material);
      blade.rotation.y = Math.PI / 4;
      blade.position.x = length * 0.8;
      group.add(blade);
    }
    const hub = new Mesh(new CylinderGeometry(width * 0.9, width * 0.9, 0.008, 16), material);
    group.add(hub);
    group.position.y = y;
    return group;
  }
  const hourHand = hand(0.26, 0.04, 0.016, HOUR_HAND_Y, steel, true);
  hourHand.position.x = CENTRE.x;
  hourHand.position.z = CENTRE.z;
  const minuteHand = hand(0.5, 0.06, 0.01, MINUTE_HAND_Y, steel, false);
  minuteHand.position.x = CENTRE.x;
  minuteHand.position.z = CENTRE.z;
  const secondsHand = hand(0.14, 0.03, 0.005, SECONDS_HAND_Y, brass, false);
  secondsHand.position.x = SECONDS.x;
  secondsHand.position.z = SECONDS.z;
  const secondsShaft = arbor(SECONDS, LAYER.first, SECONDS_HAND_Y, 0.006);
  escapement.add(secondsShaft);

  // The crystal over the motion work, hidden in the cutaway.
  const crystal = new Group();
  for (const [spot, radius] of [
    [CENTRE, 0.19],
    [STUD, 0.17],
  ] as const) {
    const disc = new Mesh(new CylinderGeometry(radius, radius, 0.004, 48), glass);
    disc.position.set(spot.x, CRYSTAL_Y, spot.z);
    crystal.add(disc);
  }

  // Tooth counts printed on each wheel (R01 criterion): small tags that sit still above their gear.
  function tag(count: number, spot: Spot, bearing: number, distance: number, y: number, size: number): Mesh {
    const label = createTextTexture(String(count), { width: 96, height: 96, fontSize: 56, lineHeight: 64, color: "#f1e6c8", background: "#14202b", bold: true, padding: 14, align: "center" });
    const m = new Mesh(new PlaneGeometry(size, size), new MeshBasicMaterial({ map: label.texture, toneMapped: false }));
    const at = polar(spot, distance, bearing);
    m.rotation.x = -Math.PI / 2;
    m.position.set(at.x, y + 0.002, at.z);
    return m;
  }
  const top = (layer: number): number => layer + FACE / 2;
  const tags = new Group();
  tags.add(
    tag(WHEELS.centreWheel.teeth, CENTRE, deg(135), 0.3, top(LAYER.second), 0.07),
    tag(WHEELS.thirdWheel.teeth, THIRD, deg(-20), 0.26, top(LAYER.first), 0.07),
    tag(WHEELS.thirdPinion.teeth, THIRD, deg(-90), 0.11, top(LAYER.second), 0.05),
    tag(WHEELS.fourthPinion.teeth, SECONDS, deg(0), 0.1, top(LAYER.first), 0.05),
    tag(WHEELS.escape.teeth, SECONDS, deg(130), 0.11, top(LAYER.escape), 0.05),
    tag(WHEELS.cannonPinion.teeth, CENTRE, deg(135), 0.08, top(LAYER.third), 0.04),
    tag(WHEELS.studWheel.teeth, STUD, deg(-90), 0.11, top(LAYER.third), 0.05),
    tag(WHEELS.studPinion.teeth, STUD, deg(-30), 0.08, top(LAYER.fourth), 0.04),
    tag(WHEELS.hourWheel.teeth, CENTRE, deg(160), 0.135, top(LAYER.fourth), 0.045),
  );

  // Pitch circles, shown in the cutaway: the rolling circles the speed ratios come from.
  const pitchCircles = new Group();
  pitchCircles.visible = false;
  for (const [spec, spot, layer] of [
    [WHEELS.fourthPinion, SECONDS, LAYER.first],
    [WHEELS.thirdWheel, THIRD, LAYER.first],
    [WHEELS.thirdPinion, THIRD, LAYER.second],
    [WHEELS.centreWheel, CENTRE, LAYER.second],
    [WHEELS.cannonPinion, CENTRE, LAYER.third],
    [WHEELS.studWheel, STUD, LAYER.third],
    [WHEELS.studPinion, STUD, LAYER.fourth],
    [WHEELS.hourWheel, CENTRE, LAYER.fourth],
  ] as const) {
    const circle = new Mesh(new TorusGeometry(gearDimensions(spec).pitchRadius, 0.0016, 5, 96), steel);
    circle.rotation.x = Math.PI / 2;
    circle.position.set(spot.x, top(layer) + 0.004, spot.z);
    pitchCircles.add(circle);
  }

  root.add(plate, escapement, thirdPart, centrePart, motionWork, tags, pitchCircles, crystal, hourHand, minuteHand, secondsHand);

  ctx.part("plate", plate);
  ctx.part("centreWheel", centrePart);
  ctx.part("thirdWheel", thirdPart);
  ctx.part("escapement", escapement);
  ctx.part("secondsHand", secondsHand);
  ctx.part("minuteHand", minuteHand);
  ctx.part("hourHand", hourHand);
  ctx.part("motionWork", motionWork);
  ctx.part("crystal", crystal);

  const axisFourthThird = axis(SECONDS, THIRD);
  const axisThirdCentre = axis(THIRD, CENTRE);
  const axisCentreStud = axis(CENTRE, STUD);
  const axisStudCentre = axis(STUD, CENTRE);
  const anchorBase = -SECONDS_BEARING;
  const ROCK = deg(4);

  let beats = model.beats;
  function sync(): void {
    const a = model.angles;
    // The seconds arbor turns clockwise; a gear's own frame runs counter-clockwise. Every other wheel's phase comes from its mesh.
    const fourthAngle = -a.seconds;
    const thirdAngle = meshedAngle(WHEELS.fourthPinion.teeth, WHEELS.thirdWheel.teeth, fourthAngle, axisFourthThird);
    const centreAngle = meshedAngle(WHEELS.thirdPinion.teeth, WHEELS.centreWheel.teeth, thirdAngle, axisThirdCentre);
    const studAngle = meshedAngle(WHEELS.cannonPinion.teeth, WHEELS.studWheel.teeth, centreAngle, axisCentreStud);
    const hourAngle = meshedAngle(WHEELS.studPinion.teeth, WHEELS.hourWheel.teeth, studAngle, axisStudCentre);
    fourth.gear.setAngle(fourthAngle);
    escapeMesh.rotation.z = fourthAngle;
    thirdWheel.gear.setAngle(thirdAngle);
    thirdPinion.gear.setAngle(thirdAngle);
    centreWheel.gear.setAngle(centreAngle);
    cannon.gear.setAngle(centreAngle);
    studWheel.gear.setAngle(studAngle);
    studPinion.gear.setAngle(studAngle);
    hourWheel.gear.setAngle(hourAngle);

    hourHand.rotation.y = Math.PI / 2 - a.hour;
    minuteHand.rotation.y = Math.PI / 2 - a.minute;
    secondsHand.rotation.y = Math.PI / 2 - a.seconds;

    const side = model.beats % 2 === 0 ? 1 : -1;
    anchorFrame.rotation.y = anchorBase + ROCK * side * (2 * model.drop - 1);

    if (model.beats !== beats) {
      beats = model.beats;
      ctx.audio.impulse(escapement, { preset: "tick", pitch: side > 0 ? 1.1 : 0.85, gain: 0.6 });
    }
  }

  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      crystal.visible = !on;
      pitchCircles.visible = on;
    },
  };
}
