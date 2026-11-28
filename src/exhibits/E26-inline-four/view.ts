import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  Path,
  PlaneGeometry,
  RGBAFormat,
  Shape,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Curve,
  Vector2,
  Vector3,
} from "three";
import type { Material, Object3D } from "three";
import { createTextTexture } from "../../core/text-texture";
import type { TextTexture } from "../../core/text-texture";
import type { ExhibitView, ViewContext } from "../types";
import {
  CAM_TEETH,
  CRANK_RADIUS,
  CRANK_TEETH,
  CYLINDERS,
  EXHAUST_LOBE,
  INTAKE_LOBE,
  ROD_LENGTH,
  SPEED_DEFAULT,
  camOutline,
  pinHeight,
} from "./model";
import type { InlineFourModel, Stroke } from "./model";

const CRANK_Y = 0.3;
const CAM_Y = 1.3;
const PITCH = 0.38;
const DECK_Y = 0.75;
const CAM_BASE = 0.09;
const SPRING_BOTTOM = DECK_Y + 0.06;
/** The follower's top face when its valve is shut. */
const TAPPET_TOP = CAM_Y - CAM_BASE;
const VALVE_OFFSET = 0.07;
const PISTON_RADIUS = 0.125;
const PISTON_HEIGHT = 0.13;
const CROWN_ABOVE_PIN = 0.06;
const SHAFT_X = 0.76;
const BOARD_TILT = 0.6;

const cylinderX = (c: number): number => (c - (CYLINDERS - 1) / 2) * PITCH;

/** A cylinder with its axis along x. */
function alongX(radius: number, length: number, segments = 24, openEnded = false): BufferGeometry {
  return new CylinderGeometry(radius, radius, length, segments, 1, openEnded).rotateZ(Math.PI / 2);
}

/** A helical spring about the y axis from y = 0 to y = height. */
class Helix extends Curve<Vector3> {
  constructor(
    private readonly radius: number,
    private readonly height: number,
    private readonly coils: number,
  ) {
    super();
  }

  getPoint(t: number, target = new Vector3()): Vector3 {
    const a = t * this.coils * 2 * Math.PI;
    return target.set(this.radius * Math.cos(a), t * this.height, this.radius * Math.sin(a));
  }
}

/** The outline of a toothed sprocket, in the plane of the shape. */
function sprocketShape(teeth: number, radius: number): Shape {
  const shape = new Shape();
  const depth = 0.012;
  const steps = teeth * 4;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r = radius + (i % 4 < 2 ? depth / 2 : -depth / 2);
    if (i === 0) shape.moveTo(r * Math.cos(a), r * Math.sin(a));
    else shape.lineTo(r * Math.cos(a), r * Math.sin(a));
  }
  shape.closePath();
  return shape;
}

/** The closed outline that runs round two circles, a belt of width `off` beyond them. */
function loopPoints(low: number, high: number, gap: number, off: number): [number, number][] {
  const out: [number, number][] = [];
  const n = 180;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const ux = Math.cos(t);
    const uy = Math.sin(t);
    // The circle whose far edge reaches further in this direction bounds the outline there.
    if (low + off >= gap * uy + high + off) out.push([(low + off) * ux, (low + off) * uy]);
    else out.push([(high + off) * ux, gap + (high + off) * uy]);
  }
  return out;
}

function ribbon(points: readonly [number, number][], hole: readonly [number, number][]): Shape {
  const shape = new Shape(points.map(([x, y]) => new Vector2(x, y)));
  shape.holes.push(new Path(hole.map(([x, y]) => new Vector2(x, y))));
  return shape;
}

/** A soft round glow, generated as pixels. */
function glowTexture(): DataTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;
      const v = Math.max(0, 1 - d) ** 2;
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 200;
      data[i + 2] = 110;
      data[i + 3] = Math.round(255 * v);
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createView(ctx: ViewContext, model: InlineFourModel): ExhibitView {
  const steel = ctx.materials.get("steel");
  const brass = ctx.materials.get("brass");
  const glass = ctx.materials.get("glass");
  const mesh = (geometry: BufferGeometry, material: Material, parent?: Object3D): Mesh => {
    const m = new Mesh(geometry, material);
    parent?.add(m);
    return m;
  };
  const group = (parent?: Object3D): Group => {
    const g = new Group();
    parent?.add(g);
    return g;
  };

  const root = new Group();
  const range = Array.from({ length: CYLINDERS }, (_, c) => c);

  // Crankshaft: main journal, a pin and two webs for each throw, and the flywheel.
  const crankshaft = group(root);
  crankshaft.position.y = CRANK_Y;
  mesh(alongX(0.03, 1.72, 16), steel, crankshaft).position.x = -0.02;
  for (const c of range) {
    const up = c === 1 || c === 2 ? -1 : 1;
    const pin = mesh(alongX(0.03, 0.09, 16), brass, crankshaft);
    pin.position.set(cylinderX(c), up * CRANK_RADIUS, 0);
    for (const side of [-1, 1]) {
      const web = mesh(new BoxGeometry(0.02, CRANK_RADIUS + 0.07, 0.1), steel, crankshaft);
      web.position.set(cylinderX(c) + side * 0.055, (up * CRANK_RADIUS) / 2, 0);
    }
  }
  const flywheel = group(crankshaft);
  mesh(alongX(0.2, 0.05, 40), steel, flywheel).position.x = -0.78;
  mesh(new BoxGeometry(0.052, 0.04, 0.03), brass, flywheel).position.set(-0.78, 0.18, 0);

  // Connecting rods and pistons.
  const rods = group(root);
  const pistons = group(root);
  const rodGeometry = new BoxGeometry(0.04, ROD_LENGTH, 0.05).translate(0, -ROD_LENGTH / 2, 0);
  const bigEnd = alongX(0.045, 0.045, 20);
  const pistonGeometry = new CylinderGeometry(PISTON_RADIUS, PISTON_RADIUS, PISTON_HEIGHT, 28);
  const ringGeometry = new TorusGeometry(PISTON_RADIUS, 0.006, 6, 28).rotateX(Math.PI / 2);
  const rodMeshes = range.map((c) => {
    const rod = group(rods);
    rod.position.x = cylinderX(c);
    mesh(rodGeometry, steel, rod);
    mesh(bigEnd, brass, rod).position.y = -ROD_LENGTH;
    return rod;
  });
  const pistonMeshes = range.map((c) => {
    const piston = group(pistons);
    piston.position.x = cylinderX(c);
    mesh(pistonGeometry, brass, piston);
    for (const y of [PISTON_HEIGHT / 2 - 0.02, PISTON_HEIGHT / 2 - 0.045]) mesh(ringGeometry, steel, piston).position.y = y;
    return piston;
  });

  // Cylinders (glass liners, webs and the head), and the crankcase below them.
  const block = group(root);
  const linerGeometry = new CylinderGeometry(0.135, 0.135, DECK_Y - 0.4, 32, 1, true);
  for (const c of range) mesh(linerGeometry, glass, block).position.set(cylinderX(c), (DECK_Y + 0.4) / 2, 0);
  for (let k = 0; k < CYLINDERS - 1; k++) {
    mesh(new BoxGeometry(0.1, DECK_Y - 0.4, 0.3), steel, block).position.set(cylinderX(k) + PITCH / 2, (DECK_Y + 0.4) / 2, 0);
  }
  mesh(new BoxGeometry(CYLINDERS * PITCH - 0.1, 0.06, 0.32), steel, block).position.set(0, DECK_Y + 0.03, 0);
  const crankcase = mesh(new BoxGeometry(CYLINDERS * PITCH - 0.1, 0.32, 0.4), steel, root);
  crankcase.position.set(0, 0.24, 0);

  // Camshaft: eight lobes cut from the outline a flat follower needs.
  const camshaft = group(root);
  camshaft.position.y = CAM_Y;
  mesh(alongX(0.035, 1.66, 16), steel, camshaft).position.x = -0.03;
  const lobeShape = new Shape(camOutline(96).map(([x, y]) => new Vector2(x, y)));
  const lobeGeometry = new ExtrudeGeometry(lobeShape, { depth: 0.04, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-0.02, 0, 0);
  for (const c of range) {
    const intake = mesh(lobeGeometry, brass, camshaft);
    intake.position.x = cylinderX(c) - VALVE_OFFSET;
    // The nose points down at the follower when the cam angle equals the lobe angle.
    intake.rotation.x = Math.PI - (INTAKE_LOBE[c] as number);
    const exhaust = mesh(lobeGeometry, steel, camshaft);
    exhaust.position.x = cylinderX(c) + VALVE_OFFSET;
    exhaust.rotation.x = Math.PI - (EXHAUST_LOBE[c] as number);
  }

  // Valves, followers and springs.
  const stemLength = TAPPET_TOP - DECK_Y;
  const springLength = TAPPET_TOP - 0.06 - SPRING_BOTTOM;
  const headGeometry = new CylinderGeometry(0.045, 0.045, 0.012, 24);
  const stemGeometry = new CylinderGeometry(0.008, 0.008, stemLength, 8).translate(0, stemLength / 2, 0);
  const tappetGeometry = new CylinderGeometry(0.03, 0.03, 0.06, 16).translate(0, stemLength - 0.03, 0);
  const springGeometry = new TubeGeometry(new Helix(0.022, springLength, 6), 72, 0.004, 5, false);
  interface Valve {
    readonly moving: Group;
    readonly spring: Group;
    readonly cylinder: number;
    readonly intake: boolean;
  }
  const valves: Valve[] = [];
  const intakeValves = group(root);
  const exhaustValves = group(root);
  for (const c of range) {
    for (const intake of [true, false]) {
      const parent = intake ? intakeValves : exhaustValves;
      const x = cylinderX(c) + (intake ? -VALVE_OFFSET : VALVE_OFFSET);
      const moving = group(parent);
      moving.position.set(x, DECK_Y, 0);
      mesh(headGeometry, intake ? brass : steel, moving).position.y = -0.006;
      mesh(stemGeometry, steel, moving);
      mesh(tappetGeometry, intake ? brass : steel, moving);
      const spring = group(parent);
      spring.position.set(x, SPRING_BOTTOM, 0);
      mesh(springGeometry, steel, spring);
      valves.push({ moving, spring, cylinder: c, intake });
    }
  }

  // Spark plugs and the glow of the flame.
  const plugs = group(root);
  const glowMap = glowTexture();
  const glows = range.map((c) => {
    const plug = group(plugs);
    plug.position.set(cylinderX(c), DECK_Y, 0);
    mesh(new CylinderGeometry(0.014, 0.014, 0.28, 10).translate(0, 0.14, 0), steel, plug);
    mesh(new CylinderGeometry(0.02, 0.02, 0.03, 6).translate(0, 0.07, 0), brass, plug);
    mesh(new CylinderGeometry(0.01, 0.01, 0.05, 8).translate(0, 0.28 + 0.025, 0), glass, plug);
    // The glow is lit by its colour, so it fades with the flame without changing what is visible.
    const material = new MeshBasicMaterial({ map: glowMap, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, toneMapped: false, color: 0x000000 });
    const glow = mesh(new PlaneGeometry(0.22, 0.22), material, plug);
    glow.raycast = () => undefined;
    return glow;
  });

  // Valve cover: shows the engine from outside, and is the part the cutaway removes.
  const valveCover = mesh(new BoxGeometry(CYLINDERS * PITCH - 0.1, 0.64, 0.34), steel, root);
  valveCover.position.set(0, 1.14, 0);

  // Timing drive: a 20-tooth sprocket on the crank, a 40-tooth sprocket on the cam and the chain round them.
  const timing = group(root);
  const crankRadius = 0.1;
  const camRadius = crankRadius * (CAM_TEETH / CRANK_TEETH);
  const orient = (g: BufferGeometry): BufferGeometry => g.rotateY(Math.PI / 2).translate(SHAFT_X - 0.02, 0, 0);
  const sprocket = (teeth: number, radius: number, y: number): Group => {
    const g = group(timing);
    g.position.y = y;
    mesh(orient(new ExtrudeGeometry(sprocketShape(teeth, radius), { depth: 0.04, bevelEnabled: false })), steel, g);
    const mark = mesh(new CylinderGeometry(0.012, 0.012, 0.05, 8).rotateZ(Math.PI / 2), brass, g);
    mark.position.set(SHAFT_X, radius * 0.7, 0);
    return g;
  };
  const crankSprocket = sprocket(CRANK_TEETH, crankRadius, CRANK_Y);
  const camSprocket = sprocket(CAM_TEETH, camRadius, CAM_Y);
  const gap = CAM_Y - CRANK_Y;
  mesh(
    new ExtrudeGeometry(ribbon(loopPoints(crankRadius, camRadius, gap, 0.022), loopPoints(crankRadius, camRadius, gap, 0.006)), { depth: 0.03, bevelEnabled: false }).rotateY(Math.PI / 2).translate(SHAFT_X - 0.015, CRANK_Y, 0),
    steel,
    timing,
  );

  // Distributor: a cap with four contacts, and the rotor that turns with the camshaft.
  const distributor = group(root);
  distributor.position.set(-0.84, CAM_Y, 0);
  mesh(alongX(0.1, 0.03, 28), steel, distributor);
  const contacts = range.map(() => mesh(alongX(0.014, 0.04, 8), brass, distributor));
  const rotor = group(distributor);
  mesh(new BoxGeometry(0.016, 0.09, 0.022).translate(0.02, 0.045, 0), brass, rotor);

  // Stroke boards in front and behind, each naming the stroke its cylinder is in.
  const boards = group(root);
  const labelTextures: TextTexture[] = [];
  const shown: (Stroke | null)[] = range.map(() => null);
  const label = (c: number, stroke: Stroke): string => `${ctx.strings.get("label.cylinder")} ${c + 1}\n${ctx.strings.get(`stroke.${stroke}`)}`;
  const drawLabel = (c: number): void => {
    const stroke = model.stroke(c);
    const texture = labelTextures[c] as TextTexture;
    texture.setText(label(c, stroke));
    shown[c] = stroke;
  };
  for (const c of range) {
    const stroke = model.stroke(c);
    const texture = createTextTexture(label(c, stroke), {
      width: 256,
      height: 112,
      fontSize: 34,
      lineHeight: 42,
      padding: 10,
      align: "center",
      bold: true,
      color: "#ffd98a",
      background: "#18120d",
    });
    labelTextures.push(texture);
    shown[c] = stroke;
    const material = new MeshBasicMaterial({ map: texture.texture, toneMapped: false });
    for (const side of [1, -1]) {
      const holder = group(boards);
      holder.position.set(cylinderX(c), 0.12, 0);
      holder.rotation.y = side === 1 ? 0 : Math.PI;
      const plate = mesh(new PlaneGeometry(0.34, 0.34 * (112 / 256)), material, holder);
      plate.position.z = 0.52;
      plate.rotation.x = -BOARD_TILT;
    }
  }

  ctx.part("crankshaft", crankshaft);
  ctx.part("flywheel", flywheel);
  ctx.part("connectingRods", rods);
  ctx.part("pistons", pistons);
  ctx.part("cylinderBlock", block);
  ctx.part("crankcase", crankcase);
  ctx.part("camshaft", camshaft);
  ctx.part("timingChain", timing);
  ctx.part("intakeValves", intakeValves);
  ctx.part("exhaustValves", exhaustValves);
  ctx.part("valveCover", valveCover);
  ctx.part("sparkPlugs", plugs);
  ctx.part("distributor", distributor);
  ctx.part("strokeBoards", boards);

  const hum = ctx.audio.loop(crankshaft, { preset: "whir", rate: 1, gain: 0 });
  ctx.strings.changes.on(() => {
    for (const c of range) drawLabel(c);
  });
  const fired = [...model.sparkCounts];

  function sync(): void {
    const crank = model.crankTotal;
    const cam = model.camTotal;
    crankshaft.rotation.x = crank;
    crankSprocket.rotation.x = crank;
    camshaft.rotation.x = cam;
    camSprocket.rotation.x = cam;
    rotor.rotation.x = cam;
    for (const c of range) {
      const angle = model.pinAngle(c);
      const pin = pinHeight(angle);
      const s = CRANK_RADIUS * Math.sin(angle);
      const rod = rodMeshes[c] as Group;
      rod.position.y = CRANK_Y + pin;
      rod.rotation.x = Math.atan2(-s, pin - CRANK_RADIUS * Math.cos(angle));
      const piston = pistonMeshes[c] as Group;
      piston.position.y = CRANK_Y + pin + CROWN_ABOVE_PIN - PISTON_HEIGHT / 2;

      const contact = model.contactAngle(c);
      const tip = contacts[c] as Mesh;
      tip.position.set(0.01, 0.09 * Math.cos(contact), 0.09 * Math.sin(contact));

      if (shown[c] !== model.stroke(c)) drawLabel(c);

      // The flame: it starts at the spark and burns out over the power stroke.
      const sinceSpark = (model.cyclePhase(c) + model.sparkAdvance) % (4 * Math.PI);
      const burn = Math.max(0, 1 - sinceSpark / (0.85 * Math.PI));
      const glow = glows[c] as Mesh;
      (glow.material as MeshBasicMaterial).color.setScalar(burn);
      glow.scale.setScalar(0.5 + 0.7 * burn);
      glow.position.y = (CRANK_Y + pin + CROWN_ABOVE_PIN - DECK_Y) / 2;

      const count = model.sparkCounts[c] as number;
      if (count !== fired[c]) {
        fired[c] = count;
        ctx.audio.impulse(plugs.children[c] as Object3D, { preset: "clank", pitch: 0.8 + 0.1 * c, gain: 0.5 });
      }
    }
    for (const v of valves) {
      const lift = v.intake ? model.intakeLift(v.cylinder) : model.exhaustLift(v.cylinder);
      v.moving.position.y = DECK_Y - lift;
      v.spring.scale.y = (springLength - lift) / springLength;
    }
    hum.update({ rate: Math.min(3, Math.max(0.3, (model.crankSpeed / SPEED_DEFAULT) * ctx.state.speed)), gain: ctx.state.playing ? 0.12 : 0 });
  }

  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      valveCover.visible = !on;
      crankcase.visible = !on;
    },
  };
}
