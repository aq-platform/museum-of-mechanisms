import { BoxGeometry, CylinderGeometry, Group, Mesh } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { GEAR_RATIO, PLUCK_MEMORY, SLOTS, SLOT_ANGLE, TEETH, TOOTH_HERTZ } from "./model";
import type { MusicBoxModel } from "./model";

const DRUM_RADIUS = 0.25;
const DRUM_LENGTH = 1.2;
const DRUM_Y = 0.6;
const PIN_LENGTH = 0.05;
const TOOTH_PITCH = DRUM_LENGTH / (TEETH + 1);
/** Most notes started by one sync, so a long gap after a pause does not burst. */
const MAX_NOTES_PER_SYNC = 6;

const toothX = (tooth: number): number => (tooth - (TEETH - 1) / 2) * TOOTH_PITCH;

export function createView(ctx: ViewContext, model: MusicBoxModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  const base = new Mesh(new BoxGeometry(1.5, 0.3, 1.7), materials.get("wood"));
  base.position.y = 0.15;
  const casePanel = new Mesh(new BoxGeometry(1.5, 0.8, 1.7), materials.get("glass"));
  casePanel.position.y = 0.7;

  // The drum turns about the x axis; pins sit at angle -slot*SLOT_ANGLE so slot s reaches the comb (top) when the angle is s*SLOT_ANGLE.
  const drum = new Group();
  drum.position.y = DRUM_Y;
  const body = new Mesh(new CylinderGeometry(DRUM_RADIUS, DRUM_RADIUS, DRUM_LENGTH, 32), materials.get("brass"));
  body.rotation.z = Math.PI / 2;
  drum.add(body);
  const drumGear = new Mesh(new CylinderGeometry(0.3, 0.3, 0.05, 32), materials.get("brass"));
  drumGear.rotation.z = Math.PI / 2;
  drumGear.position.x = DRUM_LENGTH / 2 + 0.05;
  drum.add(drumGear);

  const pins = new Group();
  const pinMeshes: Mesh[][] = [];
  const pinGeometry = new CylinderGeometry(0.012, 0.012, PIN_LENGTH, 6);
  for (let tooth = 0; tooth < TEETH; tooth++) {
    const row: Mesh[] = [];
    for (let slot = 0; slot < SLOTS; slot++) {
      const a = -slot * SLOT_ANGLE;
      const r = DRUM_RADIUS + PIN_LENGTH / 2;
      const pin = new Mesh(pinGeometry, materials.get("steel"));
      pin.position.set(toothX(tooth), r * Math.cos(a), r * Math.sin(a));
      pin.rotation.x = a;
      pin.visible = model.pins[tooth]?.[slot] === true;
      pins.add(pin);
      row.push(pin);
    }
    pinMeshes.push(row);
  }
  drum.add(pins);

  // The comb: a steel block with teeth of falling length, so the pitch falls with it.
  const comb = new Group();
  const block = new Mesh(new BoxGeometry(DRUM_LENGTH, 0.1, 0.1), materials.get("steel"));
  block.position.set(0, DRUM_Y + DRUM_RADIUS + PIN_LENGTH, 0.8);
  comb.add(block);
  const teeth: Group[] = [];
  const toothMeshes: Mesh[] = [];
  for (let tooth = 0; tooth < TEETH; tooth++) {
    const length = 0.95 - 0.02 * tooth;
    const pivot = new Group();
    pivot.position.set(toothX(tooth), DRUM_Y + DRUM_RADIUS + PIN_LENGTH, 0.8);
    const blade = new Mesh(new BoxGeometry(TOOTH_PITCH * 0.7, 0.012, length), materials.get("steel"));
    blade.position.z = -length / 2;
    pivot.add(blade);
    comb.add(pivot);
    teeth.push(pivot);
    toothMeshes.push(blade);
  }

  // The pinion that the spring motor turns, meshing with the cylinder's gear.
  const drive = new Mesh(new CylinderGeometry(0.3 / GEAR_RATIO, 0.3 / GEAR_RATIO, 0.05, 12), materials.get("steel"));
  drive.rotation.z = Math.PI / 2;
  drive.position.set(DRUM_LENGTH / 2 + 0.05, DRUM_Y - 0.3 - 0.3 / GEAR_RATIO, 0);

  // Only seen in the cutaway: the spring barrel that drives the pinion.
  const spring = new Mesh(new CylinderGeometry(0.15, 0.15, 0.1, 20), materials.get("brass"));
  spring.rotation.z = Math.PI / 2;
  spring.position.set(DRUM_LENGTH / 2 + 0.05, 0.45, 0.45);
  spring.visible = false;

  root.add(base, drum, comb, drive, spring, casePanel);

  ctx.part("base", base);
  ctx.part("case", casePanel);
  ctx.part("cylinder", body);
  ctx.part("pins", pins);
  ctx.part("comb", comb);
  ctx.part("drive", drive);
  ctx.part("spring", spring);

  let heard = model.pluckCount;
  let tick = 0;
  return {
    root,
    sync() {
      tick++;
      drum.rotation.x = model.angle;
      drive.rotation.x = model.angle * GEAR_RATIO;
      spring.rotation.x = model.angle * GEAR_RATIO;
      for (let tooth = 0; tooth < TEETH; tooth++) {
        const row = pinMeshes[tooth] ?? [];
        for (let slot = 0; slot < SLOTS; slot++) {
          const pin = row[slot];
          if (pin !== undefined) pin.visible = model.pins[tooth]?.[slot] === true;
        }
        const swing = (model.ringing[tooth] ?? 0) * 0.06 * Math.cos(tick * 1.7 + tooth);
        const pivot = teeth[tooth];
        if (pivot !== undefined) pivot.rotation.x = swing;
      }
      const total = model.pluckCount;
      const first = Math.max(heard, total - Math.min(PLUCK_MEMORY, MAX_NOTES_PER_SYNC));
      for (let n = first; n < total; n++) {
        const tooth = model.pluckRing[n % PLUCK_MEMORY] ?? 0;
        const source = toothMeshes[tooth];
        if (source !== undefined) ctx.audio.impulse(source, { preset: "chime", pitch: (TOOTH_HERTZ[tooth] ?? 523.25) / 523.25, gain: 0.5 });
      }
      heard = total;
    },
    setCutaway(on) {
      casePanel.visible = !on;
      spring.visible = on;
    },
  };
}
