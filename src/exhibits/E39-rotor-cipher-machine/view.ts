import { BoxGeometry, CylinderGeometry, Group, Mesh } from "three";
import type { ExhibitView, ViewContext } from "../types";
import type { RotorModel } from "./model";

const ROWS = ["QWERTZUIO", "ASDFGHJKL", "PYXCVBNM"] as const;
const SLOT = 0.1;
const TWO_PI = Math.PI * 2;

export function createView(ctx: ViewContext, model: RotorModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  const caseBody = new Mesh(new BoxGeometry(1.3, 0.24, 0.95), materials.get("wood"));
  caseBody.position.y = 0.12;
  const lid = new Mesh(new BoxGeometry(1.3, 0.34, 0.3), materials.get("wood"));
  lid.position.set(0, 0.41, -0.325);
  const casePart = new Group();
  casePart.add(caseBody, lid);

  // Rotor stack along x: reflector, left, middle, right (the operator sits at +z).
  const stackY = 0.5;
  const stackZ = -0.325;
  const xs = [-0.45, -0.22, 0.01, 0.24];
  const rotorGeometry = new CylinderGeometry(0.11, 0.11, 0.12, 26);
  const ridgeGeometry = new BoxGeometry(0.13, 0.02, 0.02);
  const contactGeometry = new CylinderGeometry(0.085, 0.085, 0.134, 26);
  const spinners: Group[] = [];
  const rotorParts: Group[] = [];
  const contacts = new Group();
  contacts.visible = false;
  for (let i = 0; i < 4; i++) {
    const part = new Group();
    part.position.set(xs[i] ?? 0, stackY, stackZ);
    const spin = new Group();
    const drum = new Mesh(rotorGeometry, i === 0 ? materials.get("steel") : materials.get("brass"));
    drum.rotation.z = Math.PI / 2;
    spin.add(drum);
    for (let k = 0; k < 26; k++) {
      const a = (k / 26) * TWO_PI;
      const ridge = new Mesh(ridgeGeometry, materials.get("steel"));
      ridge.position.set(0, Math.cos(a) * 0.115, Math.sin(a) * 0.115);
      ridge.rotation.x = -a;
      spin.add(ridge);
    }
    const marker = new Mesh(new BoxGeometry(0.14, 0.03, 0.04), materials.get("steel"));
    marker.position.set(0, 0.125, 0);
    spin.add(marker);
    part.add(spin);
    const core = new Mesh(contactGeometry, materials.get("steel"));
    core.rotation.z = Math.PI / 2;
    core.position.copy(part.position);
    contacts.add(core);
    spinners.push(spin);
    rotorParts.push(part);
    root.add(part);
  }

  // Windows in the lid show the letters; one small pane per rotor.
  const windows = new Group();
  for (let i = 1; i < 4; i++) {
    const pane = new Mesh(new BoxGeometry(0.1, 0.02, 0.07), materials.get("glass"));
    pane.position.set(xs[i] ?? 0, 0.585, -0.2);
    windows.add(pane);
  }

  // Keyboard on the sloping front, lamps on the board behind it.
  const keyboard = new Group();
  const lampboard = new Group();
  const keyGeometry = new CylinderGeometry(0.035, 0.035, 0.03, 12);
  const lampGeometry = new CylinderGeometry(0.025, 0.025, 0.02, 12);
  const keys: Mesh[] = [];
  const lamps: Mesh[] = [];
  const letterAt = (row: number, col: number): number => (ROWS[row] ?? "").charCodeAt(col) - 65;
  ROWS.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const x = (c - (row.length - 1) / 2) * SLOT;
      const key = new Mesh(keyGeometry, materials.get("steel"));
      key.position.set(x, 0.255, 0.32 + r * 0.1);
      keyboard.add(key);
      keys[letterAt(r, c)] = key;
      const lamp = new Mesh(lampGeometry, materials.get("brass"));
      lamp.position.set(x, 0.25, 0.0 + r * 0.1);
      lampboard.add(lamp);
      lamps[letterAt(r, c)] = lamp;
    }
  });

  root.add(casePart, windows, keyboard, lampboard, contacts);

  ctx.part("case", casePart);
  ctx.part("keyboard", keyboard);
  ctx.part("lampboard", lampboard);
  ctx.part("reflector", rotorParts[0] as Group);
  ctx.part("leftRotor", rotorParts[1] as Group);
  ctx.part("middleRotor", rotorParts[2] as Group);
  ctx.part("rightRotor", rotorParts[3] as Group);
  ctx.part("windows", windows);

  let seenPresses = model.presses;
  const seenSteps = [...model.rotorSteps];
  let lit = -1;
  let pressed = -1;
  const release = (): void => {
    if (pressed >= 0) (keys[pressed] as Mesh).position.y = 0.255;
    if (lit >= 0) {
      const lamp = lamps[lit] as Mesh;
      lamp.position.y = 0.25;
      lamp.scale.setScalar(1);
    }
    pressed = -1;
    lit = -1;
  };

  return {
    root,
    sync() {
      model.positions.forEach((p, i) => {
        (spinners[i + 1] as Group).rotation.x = (p / 26) * TWO_PI;
      });
      const last = model.lastEncipherment;
      const fresh = model.presses > seenPresses;
      if (model.presses !== seenPresses || last === null) {
        seenPresses = model.presses;
        release();
      }
      if (fresh && last !== null) {
        pressed = last.path[0] ?? -1;
        lit = last.out;
        (keys[pressed] as Mesh).position.y = 0.24;
        const lamp = lamps[lit] as Mesh;
        lamp.position.y = 0.29;
        lamp.scale.setScalar(1.5);
        ctx.audio.impulse(keys[pressed] as Mesh, { preset: "tick" });
      }
      model.rotorSteps.forEach((n, i) => {
        if (fresh && n > (seenSteps[i] ?? 0)) ctx.audio.impulse(rotorParts[i + 1] as Group, { preset: "clank", pitch: 1 + i * 0.15, gain: 0.6 });
        seenSteps[i] = n;
      });
    },
    setCutaway(on) {
      lid.visible = !on;
      windows.visible = !on;
      contacts.visible = on;
    },
  };
}
