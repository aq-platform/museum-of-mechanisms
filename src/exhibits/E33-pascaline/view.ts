import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  SRGBColorSpace,
} from "three";
import { createTextTexture, FONT_STACK } from "../../core/text-texture";
import type { ExhibitView, ViewContext } from "../types";
import { TICKS_PER_DIGIT, WHEELS } from "./model";
import type { PascalineModel } from "./model";

const TAU = 2 * Math.PI;
const SPACING = 0.27;
const BODY_WIDTH = 1.72;
const BODY_DEPTH = 0.9;
const BASE = 0.06;
const PLATE_TOP = 0.32;
const DRUM_RADIUS = 0.11;
const DRUM_HEIGHT = 0.1;
const DIAL_RADIUS = 0.125;
const DIAL_HEIGHT = 0.02;
const CARRY_DISC_RADIUS = 0.08;
const SAUTOIR_LIFT_ANGLE = 0.5;
const SAUTOIR_PIVOT_Z = -0.22;
const SAUTOIR_LENGTH = 0.3;

/** Where wheel `k` stands: the units wheel is on the right, as the visitor sees it from the front (+z). */
const columnX = (k: number): number => ((WHEELS - 1) / 2 - k) * SPACING;

/** The angle that brings digit `d` to the front. Digit d sits at angle (d + 0.5) / 10 of a turn round the rim. */
const rotationAt = (ticks: number): number => -((ticks / TICKS_PER_DIGIT + 0.5) / 10) * TAU;

/** One strip of the digits 0-9 to wrap round a drum rim. */
function digitStrip(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 64;
  const g = canvas.getContext("2d");
  if (g !== null) {
    g.fillStyle = "#efe4c4";
    g.fillRect(0, 0, 640, 64);
    g.fillStyle = "#1c1208";
    g.font = `bold 46px ${FONT_STACK}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let d = 0; d < 10; d++) g.fillText(String(d), d * 64 + 32, 34);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** The face of an input dial seen from above: ten numerals with a finger hole beside each. Digit d is at angle (d + 0.5) / 10 from the front. */
function dialFace(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d");
  if (g !== null) {
    const c = size / 2;
    g.fillStyle = "#c9a24a";
    g.fillRect(0, 0, size, size);
    g.fillStyle = "#3a2a10";
    g.font = `bold 30px ${FONT_STACK}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let d = 0; d < 10; d++) {
      const theta = ((d + 0.5) / 10) * TAU;
      g.beginPath();
      g.arc(c + Math.sin(theta) * c * 0.78, c + Math.cos(theta) * c * 0.78, 12, 0, TAU);
      g.fill();
      g.save();
      g.translate(c + Math.sin(theta) * c * 0.5, c + Math.cos(theta) * c * 0.5);
      g.rotate(-theta);
      g.fillText(String(d), 0, 0);
      g.restore();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const pad = (n: number): string => String(n).padStart(WHEELS, "0");

export function createView(ctx: ViewContext, model: PascalineModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  const frame = new Mesh(new BoxGeometry(BODY_WIDTH, BASE, BODY_DEPTH), materials.get("wood"));
  frame.position.y = BASE / 2;
  root.add(frame);

  // The casing: four walls and the brass top plate that the dials stand on.
  const wallHeight = PLATE_TOP - BASE;
  const wallY = BASE + wallHeight / 2;
  const wall = (w: number, h: number, d: number, x: number, y: number, z: number, material: "wood" | "brass"): Mesh => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), materials.get(material));
    mesh.position.set(x, y, z);
    return mesh;
  };
  const casing = new Group();
  casing.add(
    wall(BODY_WIDTH, wallHeight, 0.03, 0, wallY, BODY_DEPTH / 2 - 0.015, "wood"),
    wall(BODY_WIDTH, wallHeight, 0.03, 0, wallY, -BODY_DEPTH / 2 + 0.015, "wood"),
    wall(0.03, wallHeight, BODY_DEPTH, BODY_WIDTH / 2 - 0.015, wallY, 0, "wood"),
    wall(0.03, wallHeight, BODY_DEPTH, -BODY_WIDTH / 2 + 0.015, wallY, 0, "wood"),
    wall(BODY_WIDTH, 0.03, BODY_DEPTH, 0, PLATE_TOP - 0.015, 0, "brass"),
  );
  root.add(casing);

  // The input dials and the digit drums share a vertical shaft with the accumulator wheel, so they turn as one.
  const stripMaterial = new MeshStandardMaterial({ map: digitStrip(), roughness: 0.45, metalness: 0.2 });
  const dialMaterial = new MeshStandardMaterial({ map: dialFace(), roughness: 0.4, metalness: 0.5 });
  const drumGeometry = new CylinderGeometry(DRUM_RADIUS, DRUM_RADIUS, DRUM_HEIGHT, 48);
  const dialGeometry = new CylinderGeometry(DIAL_RADIUS, DIAL_RADIUS, DIAL_HEIGHT, 48);
  const dialFaceGeometry = new CircleGeometry(DIAL_RADIUS - 0.005, 48);
  const pointerGeometry = new BoxGeometry(0.02, 0.02, 0.04);

  const drums = new Group();
  const dials = new Group();
  const turning: Group[] = [];
  const drumMeshes: Mesh[] = [];
  for (let k = 0; k < WHEELS; k++) {
    const x = columnX(k);
    const drum = new Mesh(drumGeometry, stripMaterial);
    drum.position.set(x, PLATE_TOP + DRUM_HEIGHT / 2, 0);
    drums.add(drum);
    drumMeshes.push(drum);

    const dial = new Group();
    dial.position.set(x, PLATE_TOP + DRUM_HEIGHT + DIAL_HEIGHT / 2, 0);
    dial.add(new Mesh(dialGeometry, materials.get("brass")));
    const face = new Mesh(dialFaceGeometry, dialMaterial);
    face.rotation.x = -Math.PI / 2;
    face.position.y = DIAL_HEIGHT / 2 + 0.001;
    dial.add(face);
    dials.add(dial);
    turning.push(dial);

    // A fixed pointer in front of each wheel marks the digit that is set.
    const pointer = new Mesh(pointerGeometry, materials.get("steel"));
    pointer.position.set(x, PLATE_TOP + DRUM_HEIGHT + DIAL_HEIGHT / 2, DIAL_RADIUS + 0.03);
    root.add(pointer);
  }
  root.add(drums, dials);

  // The number the next addition will enter, printed on a plate in front of the dials.
  const label = (): string => `${ctx.strings.get("label.addend")}: ${pad(model.addend)}`;
  const plate = createTextTexture(label(), { width: 640, height: 72, fontSize: 38, color: "#2b1a08", background: "#d9c08a", align: "center", bold: true });
  const plateMesh = new Mesh(new PlaneGeometry(0.9, 0.9 / (640 / 72)), new MeshBasicMaterial({ map: plate.texture }));
  plateMesh.rotation.x = -Math.PI / 2;
  plateMesh.position.set(0, PLATE_TOP + 0.002, 0.33);
  root.add(plateMesh);

  // The mechanism under the plate, seen in the cutaway: a shaft, a ten-sided star wheel and a carry-pin disc on every wheel,
  const mechanism = new Group();
  const shaftGeometry = new CylinderGeometry(0.012, 0.012, PLATE_TOP - BASE, 10);
  const starGeometry = new CylinderGeometry(0.07, 0.07, 0.02, 10);
  const discGeometry = new CylinderGeometry(CARRY_DISC_RADIUS, CARRY_DISC_RADIUS, 0.012, 32);
  const pinGeometry = new BoxGeometry(0.04, 0.03, 0.016);
  const carryPins = new Group();
  const spinning: Group[] = [];
  for (let k = 0; k < WHEELS; k++) {
    const x = columnX(k);
    const shaft = new Mesh(shaftGeometry, materials.get("steel"));
    shaft.position.set(x, BASE + (PLATE_TOP - BASE) / 2, 0);
    mechanism.add(shaft);

    const spin = new Group();
    spin.position.set(x, 0, 0);
    const star = new Mesh(starGeometry, materials.get("steel"));
    star.position.y = 0.12;
    spin.add(star);
    const disc = new Mesh(discGeometry, materials.get("brass"));
    disc.position.y = 0.22;
    // The pin points at the next wheel at the instant this wheel completes its turn and returns to 0.
    const pinAngle = -Math.PI / 2 + 0.05 * TAU;
    const pin = new Mesh(pinGeometry, materials.get("brass"));
    pin.position.set(Math.sin(pinAngle) * 0.09, 0.22, Math.cos(pinAngle) * 0.09);
    pin.rotation.y = pinAngle;
    spin.add(disc, pin);
    carryPins.add(spin);
    spinning.push(spin);
  }
  mechanism.add(carryPins);

  // and a sautoir between each wheel and the next: a weighted lever that the pin lifts and lets fall on to the star.
  const sautoirs = new Group();
  const levers: Group[] = [];
  const armGeometry = new BoxGeometry(0.025, 0.02, SAUTOIR_LENGTH);
  const weightGeometry = new SphereGeometry(0.03, 14, 10);
  const pivotGeometry = new CylinderGeometry(0.01, 0.01, 0.05, 10);
  for (let k = 0; k < WHEELS; k++) {
    const lever = new Group();
    lever.position.set(columnX(k) - SPACING / 2, 0.14, SAUTOIR_PIVOT_Z);
    const arm = new Mesh(armGeometry, materials.get("brass"));
    arm.position.z = SAUTOIR_LENGTH / 2;
    const weight = new Mesh(weightGeometry, materials.get("steel"));
    weight.position.z = SAUTOIR_LENGTH;
    const pivot = new Mesh(pivotGeometry, materials.get("steel"));
    pivot.rotation.z = Math.PI / 2;
    lever.add(arm, weight, pivot);
    sautoirs.add(lever);
    levers.push(lever);
  }
  mechanism.add(sautoirs);
  mechanism.visible = false;
  root.add(mechanism);

  ctx.part("inputDials", dials);
  ctx.part("digitDrums", drums);
  ctx.part("carryPins", carryPins);
  ctx.part("sautoirs", sautoirs);
  ctx.part("case", casing);
  ctx.part("frame", frame);

  ctx.strings.changes.on(() => plate.setText(label()));

  let lastDigits = model.wheelTicks.map((t) => Math.floor(t / TICKS_PER_DIGIT));
  let lastCarries = model.carryCounts.slice();
  let lastLabel = label();

  const sync = (): void => {
    for (let k = 0; k < WHEELS; k++) {
      const ticks = model.wheelTicks[k] ?? 0;
      const angle = rotationAt(ticks);
      const drum = drumMeshes[k];
      if (drum !== undefined) drum.rotation.y = angle;
      const dial = turning[k];
      if (dial !== undefined) dial.rotation.y = angle;
      const spin = spinning[k];
      if (spin !== undefined) spin.rotation.y = angle;
      const lever = levers[k];
      if (lever !== undefined) lever.rotation.x = -model.sautoirLift(k) * SAUTOIR_LIFT_ANGLE;

      const digit = Math.floor(ticks / TICKS_PER_DIGIT);
      if (digit !== lastDigits[k]) ctx.audio.impulse(turning[k] ?? root, { preset: "tick", pitch: 0.9 + 0.08 * k, gain: 0.4 });
      lastDigits[k] = digit;
      const carries = model.carryCounts[k] ?? 0;
      if (carries > (lastCarries[k] ?? 0)) {
        ctx.audio.impulse(levers[k] ?? root, { preset: "clank", pitch: 1.1 - 0.05 * k, gain: 0.6 });
        if (k === WHEELS - 1) ctx.audio.impulse(plateMesh, { preset: "bell", gain: 0.5 });
      }
      lastCarries[k] = carries;
    }
    const text = label();
    if (text !== lastLabel) {
      lastLabel = text;
      plate.setText(text);
    }
  };
  sync();

  return {
    root,
    sync,
    setCutaway(on) {
      casing.visible = !on;
      mechanism.visible = on;
    },
  };
}
