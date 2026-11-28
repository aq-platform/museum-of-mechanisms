import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import { createTextTexture, MONO_STACK } from "../../core/text-texture";
import type { ExhibitView, ViewContext } from "../types";
import { SHEET_ROWS } from "./model";
import type { DifferenceEngineModel } from "./model";

const TAU = 2 * Math.PI;
const DIGITS = 5;
const WHEEL_HEIGHT = 0.15;
const WHEEL_RADIUS = 0.17;
const COLUMN_X = [-0.45, 0, 0.45] as const;
const COLUMN_Z = -0.15;
const BASE_TOP = 0.15;
const WHEELS_BOTTOM = 0.3;
const PAPER_ROWS = 10;
const COLUMN_PARTS = ["valueColumn", "firstDifferenceColumn", "secondDifferenceColumn"] as const;
const LABEL_KEYS = ["label.value", "label.first", "label.second"] as const;

/** One strip of the digits 0-9 wrapped round every wheel rim. */
function digitStrip(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 64;
  const g = canvas.getContext("2d");
  if (g !== null) {
    g.fillStyle = "#efe4c4";
    g.fillRect(0, 0, 640, 64);
    g.fillStyle = "#1c1208";
    g.font = `bold 46px ${MONO_STACK}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let d = 0; d < 10; d++) g.fillText(String(d), d * 64 + 32, 34);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** The wheel angle that turns digit `d` to the front (+z). The strip puts digit d at u = (d + 0.5) / 10 round the rim. */
const angleOfDigit = (d: number): number => -((d + 0.5) / 10) * TAU;

export function createView(ctx: ViewContext, model: DifferenceEngineModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  const frame = new Group();
  const base = new Mesh(new BoxGeometry(1.6, BASE_TOP, 1.4), materials.get("wood"));
  base.position.y = BASE_TOP / 2;
  frame.add(base);
  root.add(frame);

  // Three columns of digit wheels on vertical shafts.
  const stripMaterial = new MeshStandardMaterial({ map: digitStrip(), roughness: 0.45, metalness: 0.2 });
  const wheelGeometry = new CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, WHEEL_HEIGHT - 0.01, 40);
  const wheels: Mesh[][] = [];
  const signs: Mesh[] = [];
  COLUMN_X.forEach((x, col) => {
    const group = new Group();
    group.position.set(x, 0, COLUMN_Z);
    const shaft = new Mesh(new CylinderGeometry(0.03, 0.03, 1.1, 12), materials.get("steel"));
    shaft.position.y = BASE_TOP + 0.55;
    group.add(shaft);
    const column: Mesh[] = [];
    for (let place = 0; place < DIGITS; place++) {
      const wheel = new Mesh(wheelGeometry, stripMaterial);
      wheel.position.y = WHEELS_BOTTOM + WHEEL_HEIGHT * (place + 0.5);
      wheel.rotation.y = angleOfDigit(0);
      group.add(wheel);
      column.push(wheel);
    }
    wheels.push(column);
    const sign = new Mesh(new BoxGeometry(0.16, 0.03, 0.03), materials.get("brass"));
    sign.position.set(0, WHEELS_BOTTOM + WHEEL_HEIGHT * DIGITS + 0.1, 0.19);
    sign.visible = false;
    group.add(sign);
    signs.push(sign);
    root.add(group);
    ctx.part(COLUMN_PARTS[col] ?? "valueColumn", group);
  });

  // Column captions.
  const labels = LABEL_KEYS.map((key, col) => {
    const tex = createTextTexture(ctx.strings.get(key), { width: 256, height: 48, fontSize: 28, color: "#f4ead0", background: "#3a2a18", align: "center", bold: true });
    const plane = new Mesh(new PlaneGeometry(0.36, 0.36 / (256 / 48)), new MeshBasicMaterial({ map: tex.texture }));
    plane.position.set(COLUMN_X[col] ?? 0, BASE_TOP + 0.1, 0.24);
    root.add(plane);
    return { key, tex };
  });

  // The printing tray: a sloped sheet of paper showing the latest rows.
  const paperTex = createTextTexture("", { width: 256, height: 384, fontSize: 26, lineHeight: 33, color: "#1c1208", background: "#f1ead6", family: MONO_STACK, padding: 14 });
  const paper = new Mesh(new PlaneGeometry(0.44, 0.66), new MeshBasicMaterial({ map: paperTex.texture }));
  paper.rotation.x = -0.9;
  paper.position.set(0, BASE_TOP + 0.2, 0.45);
  root.add(paper);
  ctx.part("paper", paper);

  // The crank on the right-hand end of the drive shaft.
  const crank = new Group();
  crank.position.set(0.8, 0.5, COLUMN_Z);
  const shaft = new Mesh(new CylinderGeometry(0.035, 0.035, 0.24, 12), materials.get("steel"));
  shaft.rotation.z = Math.PI / 2;
  shaft.position.x = -0.1;
  const arm = new Mesh(new BoxGeometry(0.03, 0.3, 0.04), materials.get("steel"));
  arm.position.set(0.03, 0.15, 0);
  const knob = new Mesh(new CylinderGeometry(0.035, 0.035, 0.05, 12), materials.get("wood"));
  knob.rotation.z = Math.PI / 2;
  knob.position.set(0.055, 0.3, 0);
  crank.add(shaft, arm, knob);
  root.add(crank);
  ctx.part("crank", crank);

  // Transfer gears carry each column's total into the one before it. Hidden behind the casing.
  const transferGears = new Group();
  const gearGeometry = new CylinderGeometry(0.13, 0.13, 0.05, 14);
  const gears = [-0.225, 0.225].map((x) => {
    const gear = new Mesh(gearGeometry, materials.get("brass"));
    gear.position.set(x, WHEELS_BOTTOM - 0.07, COLUMN_Z);
    transferGears.add(gear);
    return gear;
  });
  transferGears.visible = false;
  root.add(transferGears);
  ctx.part("transferGears", transferGears);

  const casing = new Mesh(new BoxGeometry(1.3, 1.25, 0.7), materials.get("glass"));
  casing.position.set(0, BASE_TOP + 0.625, -0.15);
  root.add(casing);
  ctx.part("casing", casing);
  ctx.part("frame", frame);

  const rows = (): string => {
    const shown = model.printed.slice(-PAPER_ROWS);
    const first = model.printed.length - shown.length;
    return ["  n     f(n)", ...shown.map((v, i) => `${String(first + i).padStart(3)} ${String(v).padStart(7)}`)].join("\n");
  };

  const turnWheels = (): void => {
    model.columns.forEach((value, col) => {
      let rest = Math.abs(value);
      (wheels[col] ?? []).forEach((wheel) => {
        const target = angleOfDigit(rest % 10);
        rest = Math.floor(rest / 10);
        const diff = ((((target - wheel.rotation.y + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
        wheel.rotation.y = Math.abs(diff) < 1e-3 ? target : wheel.rotation.y + diff * 0.4;
      });
      const sign = signs[col];
      if (sign !== undefined) sign.visible = value < 0;
    });
  };

  let lastCycles = model.cycles;
  let lastText = "";
  const redrawLabels = (): void => {
    for (const l of labels) l.tex.setText(ctx.strings.get(l.key));
  };
  ctx.strings.changes.on(redrawLabels);

  const sync = (): void => {
    crank.rotation.x = -model.crankAngle;
    gears.forEach((gear, i) => {
      gear.rotation.y = (i === 0 ? 1 : -1) * model.crankAngle;
    });
    turnWheels();
    const text = rows();
    if (text !== lastText) {
      lastText = text;
      paperTex.setText(text);
    }
    if (model.cycles > lastCycles) {
      ctx.audio.impulse(crank, { preset: "clank", gain: 0.6 });
      ctx.audio.impulse(paper, { preset: "tick", pitch: 1.4 });
      if (model.printed.length === SHEET_ROWS) ctx.audio.impulse(paper, { preset: "bell", gain: 0.5 });
    }
    lastCycles = model.cycles;
  };
  sync();

  return {
    root,
    sync,
    setCutaway(on) {
      casing.visible = !on;
      transferGears.visible = on;
    },
  };
}
