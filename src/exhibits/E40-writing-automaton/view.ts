import { BoxGeometry, CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Shape } from "three";
import type { Material } from "three";
import type { ExhibitView, ViewContext } from "../types";
import type { WritingAutomatonModel } from "./model";
import { camRadius, followerDisplacement } from "./model/cams";
import type { Cam } from "./model/cams";
import { PAPER } from "./model/paper";

/** The automaton is built 2.5 times life size so that the letters are readable from the visitor's circle. */
const SCALE = 2.5;

const BASE_TOP = 0.12;
const PAPER_Y = BASE_TOP + 0.022;
const PAPER_Z = 0.15;
const SHAFT_Y = 0.5;
const SHAFT_Z = -0.55;
const CAM_X = [-0.45, 0, 0.45] as const;
const CAM_THICKNESS = 0.1;
const CAM_OUTLINE_POINTS = 240;
/** Distance from the follower rod to the lever's fulcrum, and from the fulcrum to the lever's free end. */
const LEVER_IN = 0.25;
const LEVER_OUT = 0.15;
const ROD_LENGTH = 0.35;
const NIB_LENGTH = 0.4;
const DRIVE_X = 0.72;
const GEAR_RADIUS = 0.14;
const PINION_RADIUS = 0.05;

const INK_WIDTH_PIXELS = 3.5;
const CANVAS_WIDTH = 1280;
const CANVAS_HEIGHT = Math.round((CANVAS_WIDTH * PAPER.height) / PAPER.width);

const paperToX = (x: number): number => (x - PAPER.width / 2) * SCALE;
const paperToZ = (y: number): number => PAPER_Z - (y - PAPER.height / 2) * SCALE;

/** The outline of a cam as the follower at its top sees it: the material at local angle φ is on top when the shaft is at π/2 − φ. */
function camGeometry(cam: Cam): ExtrudeGeometry {
  const shape = new Shape();
  for (let i = 0; i < CAM_OUTLINE_POINTS; i++) {
    const phi = (2 * Math.PI * i) / CAM_OUTLINE_POINTS;
    const r = SCALE * camRadius(cam, Math.PI / 2 - phi);
    if (i === 0) shape.moveTo(r * Math.cos(phi), r * Math.sin(phi));
    else shape.lineTo(r * Math.cos(phi), r * Math.sin(phi));
  }
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, { depth: CAM_THICKNESS, bevelEnabled: false, steps: 1 });
  geometry.translate(0, 0, -CAM_THICKNESS / 2);
  return geometry;
}

/** A cylinder whose axis is x, inside a group that can be turned about x. */
function axle(radius: number, length: number, material: Material, segments = 16): { turn: Group; body: Mesh } {
  const turn = new Group();
  const body = new Mesh(new CylinderGeometry(radius, radius, length, segments), material);
  body.rotation.z = Math.PI / 2;
  turn.add(body);
  return { turn, body };
}

function box(width: number, height: number, depth: number, material: Material, x: number, y: number, z: number): Mesh {
  const mesh = new Mesh(new BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  return mesh;
}

export function createView(ctx: ViewContext, model: WritingAutomatonModel): ExhibitView {
  const { materials } = ctx;
  const brass = materials.get("brass");
  const steel = materials.get("steel");
  const wood = materials.get("wood");
  const root = new Group();

  // The bed and the glass hood over the cams.
  const base = new Group();
  base.add(box(1.6, BASE_TOP, 1.35, wood, 0, BASE_TOP / 2, -0.175));
  root.add(base);
  const housing = new Group();
  const hood = box(1.2, 1.08, 0.72, materials.get("glass"), 0, BASE_TOP + 0.54, -0.45);
  housing.add(hood);
  root.add(housing);

  // The sheet: ink is drawn on a canvas as the pen writes, and cleared when the model takes a fresh sheet.
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const g = canvas.getContext("2d");
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const paper = new Group();
  paper.add(box(1.1, 0.02, 0.3, wood, 0, BASE_TOP + 0.01, PAPER_Z));
  const sheet = new Mesh(new PlaneGeometry(PAPER.width * SCALE, PAPER.height * SCALE), new MeshBasicMaterial({ map: texture }));
  sheet.rotation.x = -Math.PI / 2;
  sheet.position.set(0, PAPER_Y, PAPER_Z);
  paper.add(sheet);
  root.add(paper);

  const pixelX = (x: number): number => (x / PAPER.width) * CANVAS_WIDTH;
  const pixelY = (y: number): number => (1 - y / PAPER.height) * CANVAS_HEIGHT;
  let epoch = -1;
  let drawn = 0;
  function blank(): void {
    if (g === null) return;
    g.fillStyle = "#f1ead6";
    g.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    g.strokeStyle = "#17121f";
    g.lineWidth = INK_WIDTH_PIXELS;
    g.lineCap = "round";
    g.lineJoin = "round";
    texture.needsUpdate = true;
  }
  function drawInk(): void {
    if (model.inkEpoch !== epoch) {
      epoch = model.inkEpoch;
      drawn = 0;
      blank();
    }
    const count = model.inkCount;
    if (g === null || drawn === count) {
      drawn = count;
      return;
    }
    g.beginPath();
    for (let i = drawn; i < count; i++) {
      const x = pixelX(model.inkX[i] as number);
      const y = pixelY(model.inkY[i] as number);
      if (model.inkStart[i] === 1) {
        // A dot where the pen touches down, then the line follows.
        g.moveTo(x, y);
        g.lineTo(x + 0.01, y);
      } else if (i === drawn) {
        g.moveTo(pixelX(model.inkX[i - 1] as number), pixelY(model.inkY[i - 1] as number));
        g.lineTo(x, y);
      } else {
        g.lineTo(x, y);
      }
    }
    g.stroke();
    drawn = count;
    texture.needsUpdate = true;
  }

  // The cam shaft with the three cams that were cut from the word.
  const camShaft = new Group();
  const shaft = axle(0.025, 1.45, steel, 12);
  shaft.turn.position.set(0.04, SHAFT_Y, SHAFT_Z);
  camShaft.add(shaft.turn);
  const cams: readonly Cam[] = [model.cams.x, model.cams.y, model.cams.lift];
  const camMeshes = cams.map((cam, i) => {
    const orient = new Group();
    orient.position.set(CAM_X[i] as number, SHAFT_Y, SHAFT_Z);
    orient.rotation.y = Math.PI / 2;
    const mesh = new Mesh(camGeometry(cam), brass);
    orient.add(mesh);
    camShaft.add(orient);
    return mesh;
  });
  root.add(camShaft);

  // Followers ride the cam tops; each lever turns about its fulcrum so that its back end meets the follower.
  const fulcrumY = SHAFT_Y + SCALE * model.cams.x.base + ROD_LENGTH;
  const fulcrumZ = SHAFT_Z + LEVER_IN;
  const followers = new Group();
  const rods = CAM_X.map((x) => {
    const rod = new Mesh(new CylinderGeometry(0.012, 0.012, ROD_LENGTH, 8), steel);
    const foot = new Mesh(new CylinderGeometry(0.03, 0.03, 0.03, 12), steel);
    foot.position.y = -ROD_LENGTH / 2;
    foot.rotation.z = Math.PI / 2;
    rod.add(foot);
    rod.position.x = x;
    followers.add(rod);
    return rod;
  });
  root.add(followers);
  const levers = new Group();
  const bars = CAM_X.map((x) => {
    const pivot = new Group();
    pivot.position.set(x, fulcrumY, fulcrumZ);
    pivot.add(box(0.04, 0.03, LEVER_IN + LEVER_OUT, brass, 0, 0, (LEVER_OUT - LEVER_IN) / 2));
    levers.add(pivot);
    levers.add(box(0.03, fulcrumY - BASE_TOP, 0.03, steel, x, (fulcrumY + BASE_TOP) / 2, fulcrumZ));
    return pivot;
  });
  root.add(levers);

  // The pen rig: a bridge that slides along two rails (paper x) with a holder that slides along the bridge (paper y).
  const carriage = new Group();
  for (const px of [-0.74, 0.74]) for (const pz of [-0.02, 0.38]) carriage.add(box(0.05, 0.26, 0.05, steel, px, BASE_TOP + 0.13, pz));
  for (const pz of [-0.02, 0.38]) carriage.add(box(1.5, 0.04, 0.04, steel, 0, 0.38, pz));
  const bridge = box(0.05, 0.04, 0.46, brass, 0, 0.42, 0.18);
  const holder = box(0.07, 0.06, 0.07, brass, 0, 0.47, 0);
  carriage.add(bridge, holder);
  root.add(carriage);
  const pen = new Group();
  const nib = new Group();
  const stem = new Mesh(new CylinderGeometry(0.012, 0.012, NIB_LENGTH, 8), steel);
  stem.position.y = NIB_LENGTH / 2;
  nib.add(stem);
  pen.add(nib);
  root.add(pen);

  // The spring motor and its gear train, at the right-hand end of the shaft.
  const drive = new Group();
  const gear = axle(GEAR_RADIUS, 0.04, brass, 14);
  gear.turn.position.set(DRIVE_X, SHAFT_Y, SHAFT_Z);
  gear.turn.add(box(0.045, 0.02, 2 * GEAR_RADIUS - 0.02, steel, 0, 0, 0));
  const pinion = axle(PINION_RADIUS, 0.04, steel, 8);
  const pinionY = SHAFT_Y - GEAR_RADIUS - PINION_RADIUS;
  pinion.turn.position.set(DRIVE_X, pinionY, SHAFT_Z);
  const barrel = axle(0.12, 0.08, brass, 20);
  barrel.turn.position.set(DRIVE_X + 0.06, pinionY, SHAFT_Z);
  barrel.turn.add(box(0.09, 0.02, 0.2, steel, 0, 0, 0));
  drive.add(gear.turn, pinion.turn, barrel.turn);
  root.add(drive);

  ctx.part("base", base);
  ctx.part("paper", paper);
  ctx.part("camShaft", camShaft);
  ctx.part("followers", followers);
  ctx.part("levers", levers);
  ctx.part("carriage", carriage);
  ctx.part("pen", pen);
  ctx.part("drive", drive);
  ctx.part("housing", housing);

  const pinionTurns = GEAR_RADIUS / PINION_RADIUS;
  const hum = ctx.audio.loop(drive, { preset: "whir", rate: 1, gain: 0 });
  let camVersion = model.camVersion;
  let heardStrokes = model.strokesBegun;
  let heardTurns = model.turnsDone;

  function sync(): void {
    if (camVersion !== model.camVersion) {
      camVersion = model.camVersion;
      [model.cams.x, model.cams.y, model.cams.lift].forEach((cam, i) => {
        const mesh = camMeshes[i] as Mesh;
        mesh.geometry.dispose();
        mesh.geometry = camGeometry(cam);
      });
    }
    const angle = model.shaftAngle;
    camMeshes.forEach((mesh) => (mesh.rotation.z = angle));
    gear.turn.rotation.x = angle;
    pinion.turn.rotation.x = -angle * pinionTurns;
    barrel.turn.rotation.x = -angle * pinionTurns;

    [model.cams.x, model.cams.y, model.cams.lift].forEach((cam, i) => {
      const lift = SCALE * followerDisplacement(cam, angle);
      const rod = rods[i] as Mesh;
      rod.position.set(CAM_X[i] as number, SHAFT_Y + SCALE * cam.base + lift + ROD_LENGTH / 2, SHAFT_Z);
      (bars[i] as Group).rotation.x = Math.asin(Math.min(1, lift / LEVER_IN));
    });

    const x = paperToX(model.penX);
    const z = paperToZ(model.penY);
    bridge.position.x = x;
    holder.position.set(x, 0.47, z);
    nib.position.set(x, PAPER_Y + SCALE * model.penZ, z);

    drawInk();

    // One sound per sync at most, so a long gap out of view does not burst; a reset (counts fall) is silent.
    if (model.strokesBegun > heardStrokes) ctx.audio.impulse(nib, { preset: "tick", pitch: 1.3, gain: 0.5 });
    heardStrokes = model.strokesBegun;
    if (model.turnsDone > heardTurns) ctx.audio.impulse(drive, { preset: "clank", pitch: 0.9, gain: 0.4 });
    heardTurns = model.turnsDone;
    hum.update({ rate: Math.min(3, Math.max(0.3, model.shaftOmega * 8 * ctx.state.speed)), gain: ctx.state.playing ? 0.08 : 0 });
  }

  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      hood.visible = !on;
    },
  };
}
