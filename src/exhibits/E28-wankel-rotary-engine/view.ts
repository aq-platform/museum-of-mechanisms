import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Path,
  PlaneGeometry,
  Shape,
  BoxGeometry,
} from "three";
import type { Material, Object3D } from "three";
import { createTextTexture } from "../../core/text-texture";
import type { TextTexture } from "../../core/text-texture";
import type { ExhibitView, ViewContext } from "../types";
import { APEX_RADIUS, RING_TEETH, ROTOR_WIDTH, SPEED_DEFAULT, STROKES, SUN_TEETH } from "./model";
import type { WankelModel } from "./model";

const TAU = 2 * Math.PI;
const HALF = ROTOR_WIDTH / 2;
/** The housing's outer wall is the inner wall scaled up by this much. */
const WALL_SCALE = 1.12;
const PLATE = 0.02;
const ROTOR_HALF = HALF - 0.04;
const GEAR_DEPTH = 0.07;
const TOOTH = 0.012;
const CHAMBER_ARC = 24;
const WALL_SAMPLES = 180;
const STAGE_Y = 1;

type Pt = readonly [number, number];

/** Outline of a gear: trapezoid teeth around `pitch`, tips outward or, for an internal gear, inward. */
function gearOutline(pitch: number, teeth: number, outward: boolean): Pt[] {
  const root = outward ? pitch - TOOTH : pitch + TOOTH;
  const tip = outward ? pitch + TOOTH : pitch - TOOTH;
  const span = TAU / teeth;
  const out: Pt[] = [];
  for (let i = 0; i < teeth; i++) {
    for (const [f, r] of [[0, root], [0.15, tip], [0.5, tip], [0.65, root]] as const) {
      const a = (i + f) * span;
      out.push([r * Math.cos(a), r * Math.sin(a)]);
    }
  }
  return out;
}

function shapeOf(points: readonly Pt[]): Shape {
  const shape = new Shape();
  points.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  return shape;
}

function pathOf(points: readonly Pt[]): Path {
  const path = new Path();
  points.forEach(([x, y], i) => (i === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
  path.closePath();
  return path;
}

/** A shape extruded along z from `z0` to `z1`. */
function slab(shape: Shape, z0: number, z1: number): ExtrudeGeometry {
  return new ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, z0);
}

function pairs(flat: readonly number[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i] as number, flat[i + 1] as number]);
  return out;
}

export function createView(ctx: ViewContext, model: WankelModel): ExhibitView {
  const brass = ctx.materials.get("brass");
  const steel = ctx.materials.get("steel");
  const glass = ctx.materials.get("glass");
  const root = new Group();
  const stage = new Group();
  stage.position.y = STAGE_Y;
  root.add(stage);
  const make = (geometry: BufferGeometry, material: Material, parent: Object3D): Mesh => {
    const m = new Mesh(geometry, material);
    parent.add(m);
    return m;
  };
  const empty = (): BufferGeometry => new BufferGeometry();

  // Parts whose shape depends on the eccentricity are rebuilt when the housing is reshaped.
  const housing = new Group();
  stage.add(housing);
  const rim = make(empty(), steel, housing);
  const backPlate = make(empty(), steel, housing);
  const frontPlate = make(empty(), glass, stage);
  // The rotor and what turns with it orbit the shaft inside a carrier group, so the named part itself stays where it is
  // and only its displacement (the exploded view) moves it.
  const orbits: Group[] = [];
  const carry = (): { readonly part: Group; readonly orbit: Group } => {
    const part = new Group();
    const orbit = new Group();
    part.add(orbit);
    stage.add(part);
    orbits.push(orbit);
    return { part, orbit };
  };
  const rotorCarrier = carry();
  const rotor = make(empty(), brass, rotorCarrier.orbit);
  const gearCarrier = carry();
  const rotorGear = make(empty(), brass, gearCarrier.orbit);
  const fixedGear = make(empty(), brass, stage);
  const sparkPlug = make(new CylinderGeometry(0.028, 0.028, 0.2, 16), steel, stage);
  make(new CylinderGeometry(0.04, 0.04, 0.05, 6), steel, sparkPlug).position.y = 0.1;

  // The eccentric shaft: the shaft itself, the lobe the rotor rides on and a counterweight.
  const eccentricShaft = new Group();
  stage.add(eccentricShaft);
  const shaft = make(new CylinderGeometry(0.05, 0.05, 0.56, 20).rotateX(Math.PI / 2), steel, eccentricShaft);
  shaft.position.z = -0.14;
  const lobe = make(empty(), brass, eccentricShaft);
  const weightShape = new Shape();
  weightShape.absarc(0, 0, 0.14, Math.PI / 2, (3 * Math.PI) / 2, false);
  weightShape.closePath();
  make(slab(weightShape, -0.34, -0.3), brass, eccentricShaft);

  // Three apex seals on the rotor's corners.
  const sealCarrier = carry();
  const apexSeals = sealCarrier.orbit;
  const sealGeometry = new BoxGeometry(0.03, 0.03, 2 * ROTOR_HALF + 0.02);
  for (let k = 0; k < 3; k++) {
    const seal = make(sealGeometry, steel, apexSeals);
    const a = (k * TAU) / 3;
    seal.position.set((APEX_RADIUS - 0.012) * Math.cos(a), (APEX_RADIUS - 0.012) * Math.sin(a), 0);
    seal.rotation.z = a;
  }

  // The gas in each chamber: a flat slab that follows the wall and the rotor flank, labelled with its stroke.
  const chambers = new Group();
  stage.add(chambers);
  const slabs: BufferGeometry[] = [];
  const labels: Mesh[] = [];
  const labelTextures: TextTexture[] = [];
  const shownStroke: number[] = [];
  const vertexCount = 2 * (CHAMBER_ARC + 2);
  const indices: number[] = [];
  for (let cap = 0; cap < 2; cap++) {
    const base = cap * (CHAMBER_ARC + 2);
    for (let i = 0; i <= CHAMBER_ARC; i++) {
      const b = i === CHAMBER_ARC ? 1 : i + 2;
      indices.push(base, base + i + 1, base + b, base, base + b, base + i + 1);
    }
  }
  const strokeText = (s: number): string => ctx.strings.get(`stroke.${STROKES[s] ?? "intake"}`);
  for (let c = 0; c < 3; c++) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(3 * vertexCount), 3));
    const normals = new Float32Array(3 * vertexCount);
    for (let v = 0; v < vertexCount; v++) normals[3 * v + 2] = v < CHAMBER_ARC + 2 ? 1 : -1;
    geometry.setAttribute("normal", new BufferAttribute(normals, 3));
    geometry.setIndex(indices);
    slabs.push(geometry);
    make(geometry, glass, chambers);

    const stroke = model.strokeOf(c);
    shownStroke.push(stroke);
    const texture = createTextTexture(strokeText(stroke), { width: 256, height: 112, fontSize: 40, lineHeight: 48, padding: 10, align: "center", bold: true, color: "#ffd98a", background: "#18120d" });
    labelTextures.push(texture);
    const label = make(new PlaneGeometry(0.22, 0.22 * (112 / 256)), new MeshBasicMaterial({ map: texture.texture, toneMapped: false }), chambers);
    label.position.z = HALF + 2 * PLATE + 0.01;
    labels.push(label);
  }

  let builtRatio = Number.NaN;
  function rebuild(): void {
    builtRatio = model.radiusRatio;
    const e = model.eccentricity;
    const wall = pairs(model.wallLoop(WALL_SAMPLES));
    const outer = wall.map(([x, y]): Pt => [x * WALL_SCALE, y * WALL_SCALE]);
    rim.geometry.dispose();
    const rimShape = shapeOf(outer);
    rimShape.holes.push(pathOf(wall));
    rim.geometry = slab(rimShape, -HALF, HALF);
    backPlate.geometry.dispose();
    backPlate.geometry = slab(shapeOf(outer), -HALF - 0.03, -HALF);
    frontPlate.geometry.dispose();
    frontPlate.geometry = slab(shapeOf(outer), HALF + 0.001, HALF + 0.001 + PLATE);

    // The rotor is a triangle with a round hole holding its internal gear; the fixed gear sits on the back plate.
    const ringOuter = 3 * e + 2 * TOOTH + 0.01;
    const triangle: Pt[] = [0, 1, 2].map((k): Pt => [APEX_RADIUS * Math.cos((k * TAU) / 3), APEX_RADIUS * Math.sin((k * TAU) / 3)]);
    const rotorShape = shapeOf(triangle);
    const hole = new Path();
    hole.absarc(0, 0, ringOuter, 0, TAU, true);
    rotorShape.holes.push(hole);
    rotor.geometry.dispose();
    rotor.geometry = slab(rotorShape, -ROTOR_HALF, ROTOR_HALF);

    const ringShape = new Shape();
    ringShape.absarc(0, 0, ringOuter - 0.002, 0, TAU, false);
    ringShape.holes.push(pathOf(gearOutline(3 * e, RING_TEETH, false)));
    rotorGear.geometry.dispose();
    rotorGear.geometry = slab(ringShape, -ROTOR_HALF, -ROTOR_HALF + GEAR_DEPTH);
    fixedGear.geometry.dispose();
    fixedGear.geometry = slab(shapeOf(gearOutline(2 * e, SUN_TEETH, true)), -HALF, -HALF + GEAR_DEPTH);

    lobe.geometry.dispose();
    lobe.geometry = new CylinderGeometry(1.8 * e, 1.8 * e, 0.16, 28).rotateX(Math.PI / 2).translate(e, 0, 0.04);
    sparkPlug.position.set(0, (outer[Math.round(WALL_SAMPLES / 4)] as Pt)[1] + 0.08, 0);
  }

  ctx.part("housing", housing);
  ctx.part("rotor", rotorCarrier.part);
  ctx.part("apexSeals", sealCarrier.part);
  ctx.part("eccentricShaft", eccentricShaft);
  ctx.part("fixedGear", fixedGear);
  ctx.part("rotorGear", gearCarrier.part);
  ctx.part("combustionChambers", chambers);
  ctx.part("sparkPlug", sparkPlug);
  ctx.part("frontPlate", frontPlate);

  const hum = ctx.audio.loop(eccentricShaft, { preset: "whir", rate: 1, gain: 0 });
  let fired = model.sparkCount;

  function drawChambers(): void {
    for (let c = 0; c < 3; c++) {
      const arc = model.chamberArc(c, CHAMBER_ARC);
      const pos = (slabs[c] as BufferGeometry).getAttribute("position") as BufferAttribute;
      let cx = 0;
      let cy = 0;
      for (let i = 0; i <= CHAMBER_ARC; i++) {
        cx += arc[2 * i] as number;
        cy += arc[2 * i + 1] as number;
      }
      cx /= CHAMBER_ARC + 1;
      cy /= CHAMBER_ARC + 1;
      for (let cap = 0; cap < 2; cap++) {
        const z = cap === 0 ? ROTOR_HALF - 0.02 : -ROTOR_HALF + 0.02;
        const base = cap * (CHAMBER_ARC + 2);
        pos.setXYZ(base, cx, cy, z);
        for (let i = 0; i <= CHAMBER_ARC; i++) pos.setXYZ(base + i + 1, arc[2 * i] as number, arc[2 * i + 1] as number, z);
      }
      pos.needsUpdate = true;
      (slabs[c] as BufferGeometry).computeBoundingSphere();
      (slabs[c] as BufferGeometry).computeBoundingBox();
      // The label sits between the gas's mean point and the middle of the rotor flank.
      const mx = ((arc[0] as number) + (arc[2 * CHAMBER_ARC] as number)) / 2;
      const my = ((arc[1] as number) + (arc[2 * CHAMBER_ARC + 1] as number)) / 2;
      (labels[c] as Mesh).position.x = (cx + mx) / 2;
      (labels[c] as Mesh).position.y = (cy + my) / 2;
      const stroke = model.strokeOf(c);
      if (shownStroke[c] !== stroke) {
        shownStroke[c] = stroke;
        (labelTextures[c] as TextTexture).setText(strokeText(stroke));
      }
    }
  }

  ctx.strings.changes.on(() => {
    for (let c = 0; c < 3; c++) (labelTextures[c] as TextTexture).setText(strokeText(model.strokeOf(c)));
  });

  function sync(): void {
    if (model.radiusRatio !== builtRatio) rebuild();
    const e = model.eccentricity;
    eccentricShaft.rotation.z = model.shaftAngle;
    for (const part of orbits) {
      part.position.x = e * Math.cos(model.shaftAngle);
      part.position.y = e * Math.sin(model.shaftAngle);
      part.rotation.z = model.rotorAngle;
    }
    drawChambers();
    if (model.sparkCount !== fired) {
      fired = model.sparkCount;
      ctx.audio.impulse(sparkPlug, { preset: "clank", pitch: 1.2, gain: 0.5 });
    }
    hum.update({ rate: Math.min(3, Math.max(0.3, (model.shaftSpeed / SPEED_DEFAULT) * ctx.state.speed)), gain: ctx.state.playing ? 0.12 : 0 });
  }

  rebuild();
  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      frontPlate.visible = !on;
    },
  };
}
