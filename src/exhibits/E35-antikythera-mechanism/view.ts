import { BoxGeometry, BufferGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, RingGeometry, SphereGeometry } from "three";
import type { Material, Object3D } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createTextTexture } from "../../core/text-texture";
import { Gear } from "../../lib/parts/gear";
import { createShaft } from "../../lib/parts/rods";
import type { ExhibitView, ViewContext } from "../types";
import { METONIC_CENTRE, MAIN_CENTRE, METONIC_MONTHS, METONIC_TURNS, METONIC_YEARS, SAROS_CENTRE, SAROS_MONTHS, SAROS_TURNS, gearAngles, trainLayout } from "./train";
import type { TrainLayout } from "./train";
import type { AntikytheraModel } from "./model";

const TAU = 2 * Math.PI;

/** Height of the case's bottom above the plinth top, and the plate's extent. */
const BASE_HEIGHT = 0.08;
const PLATE_WIDTH = 1.2;
const PLATE_HEIGHT = 1.5;
const PLATE_Y = BASE_HEIGHT + 0.02 + PLATE_HEIGHT / 2;
const PLATE_Z = 0.275;
const PLATE_THICKNESS = 0.03;
const FACE_Z = PLATE_Z + PLATE_THICKNESS / 2;
const BACK_Z = -0.2;

/** Layer 0 of the train is nearest the dials; each layer lies one step behind the one before. */
const LAYER_FRONT = 0.2;
const LAYER_STEP = 0.03;
const GEAR_THICKNESS = 0.02;
const layerZ = (layer: number): number => LAYER_FRONT - LAYER_STEP * layer;

const SUN_Z = 0.3;
const MOON_Z = 0.312;
const BALL_Z = 0.335;
const SUN_LENGTH = 0.36;
const MOON_LENGTH = 0.3;
const BALL_RADIUS = 0.04;
const PIN_RADIUS = 0.12;
const PIN_SLOT_Z = -0.13;
const CRANK_Z = -0.46;
const CRANK_ARM = 0.1;

const METONIC_RADII: readonly [number, number] = [0.05, 0.2];
const SAROS_RADII: readonly [number, number] = [0.05, 0.2];

/** Notches of the crank's ratchet per turn, and the most clicks started by one sync. */
const NOTCHES_PER_TURN = 8;
const MAX_CLICKS_PER_SYNC = 4;
const MAX_CHIMES_PER_SYNC = 2;

const LABELS = [
  { key: "label.zodiac", x: MAIN_CENTRE.x, y: 1.5, width: 0.4 },
  { key: "label.metonic", x: METONIC_CENTRE.x, y: 0.24, width: 0.3 },
  { key: "label.saros", x: SAROS_CENTRE.x, y: 0.24, width: 0.3 },
] as const;

/** Where a pointer turned by `angle` (clockwise from the top, anticlockwise positive) puts a point `r` out. */
const along = (angle: number, r: number): { x: number; y: number } => ({ x: -r * Math.sin(angle), y: r * Math.cos(angle) });

/** A thin box lying on the plate, `length` along the direction `angle`, centred at `at`. */
function mark(parts: BufferGeometry[], atX: number, atY: number, angle: number, length: number, width: number): void {
  const box = new BoxGeometry(width, length, 0.004);
  box.applyMatrix4(new Matrix4().makeRotationZ(angle).setPosition(atX, atY, 0));
  parts.push(box);
}

function ringMarks(parts: BufferGeometry[], cx: number, cy: number, count: number, r0: number, r1: number, major: number, width: number): void {
  for (let i = 0; i < count; i++) {
    const angle = (TAU * i) / count;
    const isMajor = i % major === 0;
    const inner = isMajor ? r0 - (r1 - r0) * 0.6 : r0;
    const mid = along(angle, (inner + r1) / 2);
    mark(parts, cx + mid.x, cy + mid.y, angle, r1 - inner, isMajor ? width * 1.6 : width);
  }
}

/** Radius of a spiral dial's groove after `turns` turns of its pointer within one cycle. */
const spiralRadius = (radii: readonly [number, number], turns: number, total: number): number => radii[0] + ((radii[1] - radii[0]) * turns) / total;

/** A spiral of `months` ticks over `turns` turns, with a groove line along it. */
function spiralMarks(parts: BufferGeometry[], cx: number, cy: number, radii: readonly [number, number], turns: number, months: number): void {
  const steps = turns * 48;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    const angle = TAU * turns * t;
    const r = spiralRadius(radii, turns * t, turns);
    const p = along(angle, r);
    const next = along(TAU * turns * ((i + 1) / steps), spiralRadius(radii, (turns * (i + 1)) / steps, turns));
    const prev = along(TAU * turns * (i / steps), spiralRadius(radii, (turns * i) / steps, turns));
    const length = Math.hypot(next.x - prev.x, next.y - prev.y);
    mark(parts, cx + p.x, cy + p.y, Math.atan2(-(next.x - prev.x), next.y - prev.y), length * 1.05, 0.004);
  }
  for (let month = 0; month < months; month++) {
    const turnsDone = (turns * month) / months;
    const angle = TAU * turnsDone;
    const p = along(angle, spiralRadius(radii, turnsDone, turns));
    mark(parts, cx + p.x, cy + p.y, angle, 0.016, 0.003);
  }
}

function merged(parts: BufferGeometry[]): BufferGeometry {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

export function createView(ctx: ViewContext, model: AntikytheraModel): ExhibitView {
  const { materials } = ctx;
  const brass = materials.get("brass");
  const steel = materials.get("steel");
  const wood = materials.get("wood");
  const root = new Group();
  const place = <T extends Object3D>(object: T, x: number, y: number, z: number): T => {
    object.position.set(x, y, z);
    return object;
  };

  // Base, back plate and the four pillars that hold the plates apart.
  const base = place(new Mesh(new BoxGeometry(1.5, BASE_HEIGHT, 0.9), wood), 0, BASE_HEIGHT / 2, 0);
  const frame = new Group();
  frame.add(place(new Mesh(new BoxGeometry(PLATE_WIDTH, PLATE_HEIGHT, 0.02), wood), 0, PLATE_Y, BACK_Z));
  for (const x of [-0.57, 0.57]) {
    for (const y of [PLATE_Y - PLATE_HEIGHT / 2 + 0.03, PLATE_Y + PLATE_HEIGHT / 2 - 0.03]) {
      frame.add(place(createShaft(PLATE_Z - BACK_Z, 0.015, steel), x, y, (PLATE_Z + BACK_Z) / 2));
    }
  }
  const casing = place(new Mesh(new BoxGeometry(1.3, 1.62, 0.78), materials.get("glass")), 0, BASE_HEIGHT + 0.81, 0);

  // The dial plate: zodiac ring, the 12-month calendar ring, and the two spiral dials, with captions.
  const dialPlate = new Group();
  dialPlate.add(place(new Mesh(new BoxGeometry(PLATE_WIDTH, PLATE_HEIGHT, PLATE_THICKNESS), brass), 0, PLATE_Y, PLATE_Z));
  const marks: BufferGeometry[] = [];
  ringMarks(marks, MAIN_CENTRE.x, MAIN_CENTRE.y, 72, 0.385, 0.405, 6, 0.004);
  ringMarks(marks, MAIN_CENTRE.x, MAIN_CENTRE.y, 36, 0.33, 0.345, 3, 0.003);
  for (const [centre, radii, turns, months] of [
    [METONIC_CENTRE, METONIC_RADII, METONIC_TURNS, METONIC_MONTHS],
    [SAROS_CENTRE, SAROS_RADII, SAROS_TURNS, SAROS_MONTHS],
  ] as const) {
    spiralMarks(marks, centre.x, centre.y, radii, turns, months);
  }
  const dialMarks = new Mesh(merged(marks), steel);
  dialMarks.position.z = FACE_Z + 0.002;
  dialPlate.add(dialMarks);
  for (const [centre, r] of [
    [MAIN_CENTRE, 0.41],
    [MAIN_CENTRE, 0.325],
    [METONIC_CENTRE, 0.225],
    [SAROS_CENTRE, 0.225],
  ] as const) {
    dialPlate.add(place(new Mesh(new RingGeometry(r - 0.003, r, 96), steel), centre.x, centre.y, FACE_Z + 0.001));
  }
  const labels = LABELS.map((label) => {
    const tex = createTextTexture(ctx.strings.get(label.key), { width: 256, height: 40, fontSize: 24, color: "#f4ead0", background: "#3a2a18", align: "center", bold: true });
    const plane = place(new Mesh(new PlaneGeometry(label.width, label.width / (256 / 40)), new MeshBasicMaterial({ map: tex.texture })), label.x, label.y, FACE_Z + 0.002);
    dialPlate.add(plane);
    return { key: label.key, tex };
  });
  const redrawLabels = (): void => {
    for (const l of labels) l.tex.setText(ctx.strings.get(l.key));
  };
  ctx.strings.changes.on(redrawLabels);

  // The gear train: static shafts and gears whose angles come from the train's own tooth counts.
  const layout: TrainLayout = trainLayout();
  const gearTrain = new Group();
  const turning = new Map<string, Mesh>();
  const shaftTop = layerZ(0) + GEAR_THICKNESS;
  for (const [name, at] of Object.entries(layout.arbors)) {
    const front = name === "main" ? FACE_Z : shaftTop;
    const back = name === "crank" ? CRANK_Z : BACK_Z;
    gearTrain.add(place(createShaft(front - back, 0.008, steel), at.x, at.y, (front + back) / 2));
  }
  for (const spec of layout.gears) {
    const bore = Math.min(0.01, 0.4 * spec.teeth * spec.module * 0.5);
    const gear = new Gear({ teeth: spec.teeth, module: spec.module }, spec.id === "a1" || spec.id === "si" ? steel : brass, { thickness: GEAR_THICKNESS, bore });
    gearTrain.add(place(gear.mesh, spec.x, spec.y, layerZ(spec.layer)));
    turning.set(spec.id, gear.mesh);
  }

  // The pin and slot: gear k1 carries the pin, an arm with a slot follows it from a pivot slightly off k1's axis.
  const pinSlot = new Group();
  pinSlot.position.set(MAIN_CENTRE.x, MAIN_CENTRE.y, PIN_SLOT_Z);
  const carrier = new Group();
  carrier.add(new Mesh(new CylinderGeometry(PIN_RADIUS + 0.025, PIN_RADIUS + 0.025, 0.01, 40), brass).rotateX(Math.PI / 2));
  const pin = new Mesh(new CylinderGeometry(0.01, 0.01, 0.04, 12), steel);
  pin.rotation.x = Math.PI / 2;
  pin.position.set(0, PIN_RADIUS, 0.02);
  carrier.add(pin);
  const arm = new Group();
  arm.add(place(new Mesh(new BoxGeometry(0.03, 0.4, 0.008), steel), 0, 0.15, 0.011));
  arm.add(place(new Mesh(new BoxGeometry(0.008, 0.28, 0.01), wood), 0, PIN_RADIUS, 0.014));
  arm.position.z = 0;
  pinSlot.add(carrier, arm);

  // Pointers and the phase ball.
  const bar = (length: number, width: number, material: Material): Mesh => place(new Mesh(new BoxGeometry(width, length, 0.006), material), 0, length / 2, 0);
  const sunPointer = new Group();
  sunPointer.add(bar(SUN_LENGTH, 0.012, steel));
  sunPointer.add(place(new Mesh(new CylinderGeometry(0.035, 0.035, 0.01, 24), brass).rotateX(Math.PI / 2), 0, SUN_LENGTH, 0));
  sunPointer.position.set(MAIN_CENTRE.x, MAIN_CENTRE.y, SUN_Z);
  const moonPointer = new Group();
  moonPointer.add(bar(MOON_LENGTH, 0.01, steel));
  moonPointer.position.set(MAIN_CENTRE.x, MAIN_CENTRE.y, MOON_Z);
  // The ball sits on the end of an invisible arm that turns with the Moon pointer, so the part itself stays put.
  const phaseBall = new Group();
  phaseBall.position.set(MAIN_CENTRE.x, MAIN_CENTRE.y, BALL_Z);
  const ball = place(new Group(), 0, MOON_LENGTH + BALL_RADIUS, 0);
  ball.add(new Mesh(new SphereGeometry(BALL_RADIUS, 20, 12, 0, Math.PI), brass));
  ball.add(new Mesh(new SphereGeometry(BALL_RADIUS, 20, 12, Math.PI, Math.PI), wood));
  phaseBall.add(ball);
  const spiralPointer = (centre: { x: number; y: number }): { group: Group; follower: Mesh } => {
    const group = new Group();
    const follower = place(new Mesh(new BoxGeometry(0.008, 1, 0.006), steel), 0, 0.5, 0);
    group.add(follower);
    group.position.set(centre.x, centre.y, SUN_Z);
    return { group, follower };
  };
  const metonic = spiralPointer(METONIC_CENTRE);
  const saros = spiralPointer(SAROS_CENTRE);

  // The crank: an arm and a wooden knob on the end of a's shaft, outside the back plate.
  const crank = new Group();
  crank.add(place(new Mesh(new BoxGeometry(0.02, CRANK_ARM, 0.02), steel), 0, CRANK_ARM / 2, 0));
  crank.add(place(new Mesh(new CylinderGeometry(0.022, 0.022, 0.07, 14), wood).rotateX(Math.PI / 2), 0, CRANK_ARM, -0.03));
  const crankAt = layout.arbors.crank;
  if (crankAt !== undefined) crank.position.set(crankAt.x, crankAt.y, CRANK_Z);

  root.add(base, frame, gearTrain, pinSlot, crank, dialPlate, sunPointer, moonPointer, phaseBall, metonic.group, saros.group, casing);

  ctx.part("base", base);
  ctx.part("case", casing);
  ctx.part("frame", frame);
  ctx.part("dialPlate", dialPlate);
  ctx.part("gearTrain", gearTrain);
  ctx.part("pinSlot", pinSlot);
  ctx.part("sunPointer", sunPointer);
  ctx.part("moonPointer", moonPointer);
  ctx.part("phaseBall", phaseBall);
  ctx.part("metonicPointer", metonic.group);
  ctx.part("sarosPointer", saros.group);
  ctx.part("crank", crank);

  const pointSpiral = (target: { group: Group; follower: Mesh }, angle: number, radii: readonly [number, number], turns: number): void => {
    target.group.rotation.z = angle;
    const cycle = ((angle / TAU) % turns + turns) % turns;
    target.follower.scale.y = spiralRadius(radii, cycle, turns);
    target.follower.position.y = target.follower.scale.y / 2;
  };

  let clicks = Math.floor((model.crankAngle * NOTCHES_PER_TURN) / TAU);
  let months = Math.floor(model.months);
  let cycles = Math.floor(model.sunAngle / TAU / METONIC_YEARS);
  return {
    root,
    sync() {
      const angles = gearAngles(layout, model.crankAngle);
      for (const [id, mesh] of turning) mesh.rotation.z = angles[id] ?? 0;
      crank.rotation.z = -model.crankAngle;
      carrier.rotation.z = model.pinAngle;
      const apse = along(model.apseAngle, model.pinOffset * PIN_RADIUS);
      arm.position.x = apse.x;
      arm.position.y = apse.y;
      arm.rotation.z = model.slotAngle;
      sunPointer.rotation.z = model.sunAngle;
      moonPointer.rotation.z = model.moonAngle;
      phaseBall.rotation.z = model.moonAngle;
      // New moon shows the dark half; full moon turns the lit half to the viewer.
      ball.rotation.y = model.moonAngle - model.sunAngle + Math.PI;
      pointSpiral(metonic, model.metonicAngle, METONIC_RADII, METONIC_TURNS);
      pointSpiral(saros, model.sarosAngle, SAROS_RADII, SAROS_TURNS);

      // Sounds follow the model's counters, so nothing sounds while the model stands still.
      const notches = Math.floor((model.crankAngle * NOTCHES_PER_TURN) / TAU);
      for (let n = Math.max(clicks + 1, notches - MAX_CLICKS_PER_SYNC + 1); n <= notches; n++) ctx.audio.impulse(crank, { preset: "tick", gain: 0.5 });
      clicks = notches;
      const wholeMonths = Math.floor(model.months);
      for (let n = Math.max(months + 1, wholeMonths - MAX_CHIMES_PER_SYNC + 1); n <= wholeMonths; n++) ctx.audio.impulse(phaseBall, { preset: "chime", pitch: 1.5, gain: 0.3 });
      months = wholeMonths;
      const whole = Math.floor(model.sunAngle / TAU / METONIC_YEARS);
      if (whole > cycles) ctx.audio.impulse(metonic.group, { preset: "bell", gain: 0.5 });
      cycles = whole;
    },
    setCutaway(on) {
      casing.visible = !on;
      dialPlate.visible = !on;
    },
  };
}
