import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { COLUMNS, ROWS } from "./model";
import type { JacquardModel } from "./model";

const TAU = 2 * Math.PI;
const COLUMN_PITCH = 0.12;
const HEAD_Y = 1.4;
const HOOK_LENGTH = 0.3;
const CYLINDER_Z = -0.39;
const CYLINDER_RADIUS = 0.25;
/** Distance from the cylinder axis to a flat face of its eight-sided drum. */
const APOTHEM = CYLINDER_RADIUS * Math.cos(Math.PI / ROWS);
const CARD_THICKNESS = 0.012;
const NEEDLE_LENGTH = -CYLINDER_Z - APOTHEM - CARD_THICKNESS;
/** Centre of a needle that has found a hole: between the card face and the hooks. */
const NEEDLE_Z = CYLINDER_Z + APOTHEM + CARD_THICKNESS + NEEDLE_LENGTH / 2;
const NEEDLE_RETREAT = 0.03;
const CLOTH_Z = 0.5;
const CELL_HEIGHT = 0.085;
const CLOTH_TOP = 0.86;
const CELL_PIXELS = 32;

/** The cloth drawn from the model: brass where the warp thread was lifted over the weft, steel where the weft crossed over it. */
function drawCloth(canvas: HTMLCanvasElement, model: JacquardModel): void {
  const g = canvas.getContext("2d");
  if (g === null) return;
  g.fillStyle = "#5a3d22";
  g.fillRect(0, 0, canvas.width, canvas.height);
  for (let r = 0; r < ROWS; r++) {
    if (model.woven[r] !== 1) continue;
    for (let c = 0; c < COLUMNS; c++) {
      g.fillStyle = model.cloth[r * COLUMNS + c] === 1 ? "#c9a24a" : "#7c8794";
      g.fillRect(c * CELL_PIXELS + 1, r * CELL_PIXELS + 1, CELL_PIXELS - 2, CELL_PIXELS - 2);
    }
  }
}

const columnX = (c: number): number => (c - (COLUMNS - 1) / 2) * COLUMN_PITCH;

export function createView(ctx: ViewContext, model: JacquardModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();
  const brass = materials.get("brass");
  const steel = materials.get("steel");
  const wood = materials.get("wood");

  // The frame: a base, four posts and two top rails. A hood over the needles is lifted away in the cutaway.
  const frame = new Group();
  const base = new Mesh(new BoxGeometry(1.6, 0.1, 1.5), wood);
  base.position.y = 0.05;
  frame.add(base);
  const post = new BoxGeometry(0.06, 1.7, 0.06);
  for (const x of [-0.68, 0.68]) {
    for (const z of [-0.62, 0.62]) {
      const p = new Mesh(post, wood);
      p.position.set(x, 0.85, z);
      frame.add(p);
    }
  }
  for (const z of [-0.62, 0.62]) {
    const rail = new Mesh(new BoxGeometry(1.42, 0.06, 0.06), wood);
    rail.position.set(0, 1.73, z);
    frame.add(rail);
  }
  const hood = new Mesh(new BoxGeometry(1.1, 0.1, NEEDLE_LENGTH), wood);
  hood.position.set(0, HEAD_Y, NEEDLE_Z);
  frame.add(hood);

  // The crank wheel on the right-hand side; its handle turns once for each row woven.
  const crank = new Group();
  crank.position.set(0.78, 0.6, 0);
  const crankAxle = new Mesh(new CylinderGeometry(0.02, 0.02, 0.08, 12), steel);
  crankAxle.rotation.z = Math.PI / 2;
  crankAxle.position.x = -0.04;
  const crankSpin = new Group();
  const disc = new Mesh(new CylinderGeometry(0.18, 0.18, 0.04, 28), brass);
  disc.rotation.z = Math.PI / 2;
  const handle = new Mesh(new CylinderGeometry(0.03, 0.03, 0.06, 10), steel);
  handle.rotation.z = Math.PI / 2;
  handle.position.set(0.05, 0.13, 0);
  crankSpin.add(disc, handle);
  crank.add(crankAxle, crankSpin);

  // The card cylinder: an eight-sided drum, one face for each card, turning about the x axis.
  const cylinder = new Group();
  cylinder.position.set(0, HEAD_Y, CYLINDER_Z);
  const drum = new Group();
  const core = new Mesh(new CylinderGeometry(CYLINDER_RADIUS, CYLINDER_RADIUS, 1.1, ROWS, 1, false, -Math.PI / ROWS), brass);
  core.rotation.z = Math.PI / 2;
  const axle = new Mesh(new CylinderGeometry(0.02, 0.02, 1.3, 10), steel);
  axle.rotation.z = Math.PI / 2;
  drum.add(core, axle);
  cylinder.add(drum);

  // The cards, laid on the faces of the drum. A card has a round hole wherever the pattern asks for one.
  const cards = new Group();
  cards.position.copy(cylinder.position);
  const cardSpin = new Group();
  const holes: Mesh[][] = [];
  const plate = new BoxGeometry(1, CARD_THICKNESS, 0.18);
  const hole = new CylinderGeometry(0.028, 0.028, CARD_THICKNESS + 0.006, 14);
  for (let k = 0; k < ROWS; k++) {
    const theta = (k * TAU) / ROWS;
    const card = new Group();
    card.position.set(0, (APOTHEM + CARD_THICKNESS / 2) * Math.sin(theta), (APOTHEM + CARD_THICKNESS / 2) * Math.cos(theta));
    card.rotation.x = Math.PI / 2 - theta;
    card.add(new Mesh(plate, wood));
    const row: Mesh[] = [];
    for (let c = 0; c < COLUMNS; c++) {
      const h = new Mesh(hole, steel);
      h.position.x = columnX(c);
      row.push(h);
      card.add(h);
    }
    holes.push(row);
    cardSpin.add(card);
  }
  cards.add(cardSpin);

  // Hooks stand over the griffe; a needle for each reads the card and is only shown in the cutaway.
  const hooks = new Group();
  const hookRods: Mesh[] = [];
  const needles: Mesh[] = [];
  const rod = new CylinderGeometry(0.012, 0.012, HOOK_LENGTH, 8);
  const foot = new BoxGeometry(0.045, 0.015, 0.05);
  const needle = new CylinderGeometry(0.008, 0.008, NEEDLE_LENGTH, 6);
  for (let c = 0; c < COLUMNS; c++) {
    const hook = new Mesh(rod, steel);
    hook.position.set(columnX(c), HEAD_Y, 0);
    const toe = new Mesh(foot, steel);
    toe.position.y = -HOOK_LENGTH / 2 + 0.0075;
    hook.add(toe);
    hooks.add(hook);
    hookRods.push(hook);
    const n = new Mesh(needle, steel);
    n.rotation.x = Math.PI / 2;
    n.position.set(columnX(c), HEAD_Y, NEEDLE_Z);
    n.visible = false;
    hooks.add(n);
    needles.push(n);
  }

  // The griffe: a bar that rises under the hooks and carries those that rest on it.
  const griffeBase = HEAD_Y - HOOK_LENGTH / 2 - 0.015;
  const griffe = new Group();
  const bar = new Mesh(new BoxGeometry(1.0, 0.03, 0.12), brass);
  bar.position.y = griffeBase;
  griffe.add(bar);

  // Harness cords hang from the hooks and carry the warp threads forward to the cloth.
  const warp = new Group();
  const cords: Mesh[] = [];
  const cord = new CylinderGeometry(0.006, 0.006, 0.3, 6);
  const thread = new CylinderGeometry(0.004, 0.004, CLOTH_Z, 6);
  for (let c = 0; c < COLUMNS; c++) {
    const cordMesh = new Mesh(cord, brass);
    cordMesh.position.set(columnX(c), HEAD_Y - HOOK_LENGTH / 2 - 0.15, 0);
    const lead = new Mesh(thread, brass);
    lead.rotation.x = Math.PI / 2;
    lead.position.set(0, -0.15, CLOTH_Z / 2);
    cordMesh.add(lead);
    warp.add(cordMesh);
    cords.push(cordMesh);
  }

  // The cloth: a board with one cell for each crossing, drawn on a texture that the model's woven rows repaint.
  const cloth = new Group();
  cloth.position.z = CLOTH_Z;
  const board = new Mesh(new BoxGeometry(1.04, 0.76, 0.03), wood);
  board.position.y = CLOTH_TOP - 0.34;
  const canvas = document.createElement("canvas");
  canvas.width = COLUMNS * CELL_PIXELS;
  canvas.height = ROWS * CELL_PIXELS;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const fabric = new Mesh(
    new PlaneGeometry(COLUMNS * COLUMN_PITCH, ROWS * CELL_HEIGHT),
    new MeshStandardMaterial({ map: texture, roughness: 0.8, metalness: 0.05 }),
  );
  fabric.position.set(0, CLOTH_TOP - (ROWS * CELL_HEIGHT) / 2, 0.0155);
  cloth.add(board, fabric);

  root.add(frame, crank, cylinder, cards, hooks, griffe, warp, cloth);
  ctx.part("frame", frame);
  ctx.part("crank", crank);
  ctx.part("cylinder", cylinder);
  ctx.part("cards", cards);
  ctx.part("hooks", hooks);
  ctx.part("griffe", griffe);
  ctx.part("warp", warp);
  ctx.part("cloth", cloth);

  let punched = -1;
  let drawn = -1;
  let picksHeard = model.picks;
  let turnsHeard = model.turns;
  let cutaway = false;
  return {
    root,
    sync() {
      crankSpin.rotation.x = model.angle;
      const angle = model.cylinderAngle;
      drum.rotation.x = angle;
      cardSpin.rotation.x = angle;
      bar.position.y = griffeBase + model.griffeHeight;
      for (let c = 0; c < COLUMNS; c++) {
        const lift = model.hookHeights[c] ?? 0;
        const hookRod = hookRods[c];
        const cordMesh = cords[c];
        if (hookRod !== undefined) hookRod.position.y = HEAD_Y + lift;
        if (cordMesh !== undefined) cordMesh.position.y = HEAD_Y - HOOK_LENGTH / 2 - 0.15 + lift;
        const n = needles[c];
        if (n !== undefined) n.position.z = NEEDLE_Z - (model.engaged[c] === 1 ? 0 : NEEDLE_RETREAT);
      }
      if (punched !== model.punchVersion) {
        punched = model.punchVersion;
        for (let k = 0; k < ROWS; k++) {
          for (let c = 0; c < COLUMNS; c++) {
            const h = holes[k]?.[c];
            if (h !== undefined) h.visible = model.cards[k * COLUMNS + c] === 1;
          }
        }
      }
      if (drawn !== model.clothVersion) {
        drawn = model.clothVersion;
        drawCloth(canvas, model);
        texture.needsUpdate = true;
      }
      // Sounds follow the mechanism: the cards index, then the griffe clanks as the weft goes in.
      if (model.turns !== turnsHeard) {
        turnsHeard = model.turns;
        ctx.audio.impulse(cylinder, { preset: "tick", gain: 0.6 });
      }
      if (model.picks !== picksHeard) {
        picksHeard = model.picks;
        let lifted = 0;
        for (let c = 0; c < COLUMNS; c++) lifted += model.engaged[c] ?? 0;
        ctx.audio.impulse(griffe, { preset: "clank", pitch: 0.8 + 0.05 * lifted, gain: 0.5 });
      }
    },
    setCutaway(on) {
      if (on === cutaway) return;
      cutaway = on;
      hood.visible = !on;
      for (const n of needles) n.visible = on;
    },
  };
}
