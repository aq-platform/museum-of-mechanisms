import { BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Quaternion, Shape, TorusGeometry, Vector3 } from "three";
import type { LoopHandle } from "../../audio/engine";
import type { ExhibitView, ViewContext } from "../types";
import { WaterMesh } from "../E29-archimedes-screw/water-view";
import {
  BASE,
  CAM_BASE_RADIUS,
  CAM_RISE,
  FLUME,
  HAMMER,
  HELVE_THICKNESS,
  PIPE,
  TAIL_TANK,
  TWO_PI,
  UPPER_TANK,
  WALL,
  WATER,
  WHEEL,
} from "./geometry";
import type { Vec3 } from "./geometry";
import type { WheelModel } from "./model";

const PIPE_RADIUS = 0.022;
const CAM_THICKNESS = 0.12;
const SPOKES = 6;
/** The axle runs from the near bearing to the far one, along z. */
const AXLE = { z0: -0.34, z1: 0.58 } as const;
const BEARING_Z = [-0.3, 0.3, 0.57] as const;
const GATE_TRAVEL = 0.06;

/** The cam drum's outline, a sawtooth per lobe: the radius rises over CAM_RISE of a period, then drops. Drawn clockwise from the top. */
function camGeometry(lobes: number): BufferGeometry {
  const period = TWO_PI / lobes;
  const lift = HAMMER.maxLift;
  const shape = new Shape();
  let first = true;
  const point = (angle: number, radius: number): void => {
    const x = radius * Math.sin(angle);
    const y = radius * Math.cos(angle);
    if (first) shape.moveTo(x, y);
    else shape.lineTo(x, y);
    first = false;
  };
  const samples = 14;
  for (let k = 0; k < lobes; k++) {
    // Seen from the top as the drum turns clockwise, the contact meets the ramp from its low end to its high end.
    const end = (k + 1) * period;
    point(end - period, CAM_BASE_RADIUS);
    point(end - CAM_RISE * period, CAM_BASE_RADIUS);
    for (let s = 0; s <= samples; s++) {
      const u = CAM_RISE * (1 - s / samples);
      point(end - period * u, CAM_BASE_RADIUS + (lift * u) / CAM_RISE);
    }
  }
  const g = new ExtrudeGeometry(shape, { depth: CAM_THICKNESS, bevelEnabled: false });
  g.translate(0, 0, -CAM_THICKNESS / 2);
  return g;
}

const UP = new Vector3(0, 1, 0);

/** Stands a unit-height cylinder on the segment a-b. */
function place(mesh: Mesh, a: Vec3, b: Vec3): void {
  const from = new Vector3(a.x, a.y, a.z);
  const d = new Vector3(b.x, b.y, b.z).sub(from);
  mesh.position.copy(from).addScaledVector(d, 0.5);
  mesh.scale.set(1, d.length(), 1);
  mesh.quaternion.copy(new Quaternion().setFromUnitVectors(UP, d.normalize()));
}

export function createView(ctx: ViewContext, model: WheelModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();
  const box = (w: number, h: number, d: number, material: "brass" | "steel" | "wood" | "glass"): Mesh => new Mesh(new BoxGeometry(w, h, d), materials.get(material));

  // Base and posts.
  const frame = new Group();
  const plate = box(2 * BASE.halfWidth, BASE.thickness, 2 * BASE.halfDepth, "wood");
  plate.position.y = BASE.thickness / 2;
  frame.add(plate);
  const post = (x: number, z: number, top: number, size = 0.04): void => {
    const p = box(size, top - BASE.thickness, size, "wood");
    p.position.set(x, BASE.thickness + (top - BASE.thickness) / 2, z);
    frame.add(p);
  };
  for (const z of BEARING_Z) post(WHEEL.cx, z, WHEEL.cy - 0.03);
  const bearings = BEARING_Z.map((z) => {
    const b = box(0.07, 0.06, 0.05, "steel");
    b.position.set(WHEEL.cx, WHEEL.cy - 0.03, z);
    return b;
  });
  frame.add(...bearings);
  // The reservoir stands on four posts. A gantry over the wheel carries the flume.
  for (const x of [UPPER_TANK.x0 + 0.02, UPPER_TANK.x1 - 0.02]) for (const z of [UPPER_TANK.z0 + 0.02, UPPER_TANK.z1 - 0.02]) post(x, z, UPPER_TANK.floorY);
  const gantryX = -0.2;
  const flumeHeight = (x: number): number => FLUME.outlet.y + ((FLUME.lip.y - FLUME.outlet.y) * (x - FLUME.outlet.x)) / (FLUME.lip.x - FLUME.outlet.x);
  const gantryTop = flumeHeight(gantryX) - 0.04;
  for (const z of [-0.3, 0.3]) post(gantryX, z, gantryTop);
  const beam = box(0.04, 0.03, 0.64, "wood");
  beam.position.set(gantryX, gantryTop + 0.015, 0);
  frame.add(beam);
  // The helve's pivot posts and the anvil's stump.
  for (const dz of [-0.05, 0.05]) post(HAMMER.pivot.x, HAMMER.z + dz, HAMMER.pivot.y - 0.01, 0.03);
  const pivotPin = new Mesh(new CylinderGeometry(0.012, 0.012, 0.14, 12).rotateX(Math.PI / 2), materials.get("steel"));
  pivotPin.position.set(HAMMER.pivot.x, HAMMER.pivot.y, HAMMER.z);
  frame.add(pivotPin);
  const anvilX = HAMMER.pivot.x + HAMMER.headArm;
  const headBottom = HAMMER.pivot.y - HELVE_THICKNESS / 2 - HAMMER.headSize.y;
  const anvilHeight = 0.035;
  const stump = new Mesh(new CylinderGeometry(0.09, 0.1, headBottom - anvilHeight - BASE.thickness, 18), materials.get("wood"));
  stump.position.set(anvilX, BASE.thickness + (headBottom - anvilHeight - BASE.thickness) / 2, HAMMER.z);
  frame.add(stump);
  const anvil = box(HAMMER.headSize.x + 0.06, anvilHeight, HAMMER.headSize.z + 0.06, "steel");
  anvil.position.set(anvilX, headBottom - anvilHeight / 2, HAMMER.z);

  // The wheel, its buckets, the axle and the cam drum all turn together.
  const spin = new Group();
  spin.position.set(WHEEL.cx, WHEEL.cy, 0);
  const wheel = new Group();
  for (const z of [-WHEEL.width / 2, WHEEL.width / 2]) {
    const ring = new Mesh(new TorusGeometry(WHEEL.rimRadius - 0.01, 0.012, 8, 48), materials.get("wood"));
    ring.position.z = z;
    wheel.add(ring);
    for (let k = 0; k < SPOKES; k++) {
      const length = WHEEL.rimRadius - WHEEL.hubRadius;
      const spoke = box(0.025, length, 0.02, "wood");
      const angle = (k * TWO_PI) / SPOKES;
      const r = WHEEL.hubRadius + length / 2;
      spoke.position.set(r * Math.sin(angle), r * Math.cos(angle), z);
      spoke.rotation.z = -angle;
      wheel.add(spoke);
    }
  }
  const hub = new Mesh(new CylinderGeometry(WHEEL.hubRadius, WHEEL.hubRadius, WHEEL.width + 0.04, 20).rotateX(Math.PI / 2), materials.get("wood"));
  wheel.add(hub);

  const buckets = new Group();
  const sector = TWO_PI / WHEEL.buckets;
  const wallLength = WHEEL.rimRadius - 0.37;
  for (let b = 0; b < WHEEL.buckets; b++) {
    const angle = b * sector;
    const wall = box(0.012, wallLength, WHEEL.width, "wood");
    const r = 0.37 + wallLength / 2;
    wall.position.set(r * Math.sin(angle), r * Math.cos(angle), 0);
    wall.rotation.z = -angle;
    buckets.add(wall);
  }
  buckets.add(new Mesh(new CylinderGeometry(0.37, 0.37, WHEEL.width, 36, 1, true).rotateX(Math.PI / 2), materials.get("wood")));

  const axle = new Mesh(new CylinderGeometry(WHEEL.axleRadius, WHEEL.axleRadius, AXLE.z1 - AXLE.z0, 16).rotateX(Math.PI / 2), materials.get("steel"));
  axle.position.z = (AXLE.z0 + AXLE.z1) / 2;
  const camDrum = new Group();
  let camMesh = new Mesh(camGeometry(model.lobes), materials.get("brass"));
  camMesh.position.z = HAMMER.z;
  camDrum.add(camMesh);
  spin.add(wheel, buckets, axle, camDrum);

  // The hammer: the helve turns about its pivot, the head hangs from its end.
  const hammer = new Group();
  hammer.position.set(HAMMER.pivot.x, HAMMER.pivot.y, HAMMER.z);
  const helveLength = HAMMER.headArm + 0.08;
  const helve = box(helveLength, HELVE_THICKNESS, HAMMER.helveWidth, "wood");
  helve.position.x = helveLength / 2 - 0.05;
  const head = box(HAMMER.headSize.x, HAMMER.headSize.y, HAMMER.headSize.z, "steel");
  head.position.set(HAMMER.headArm, -HELVE_THICKNESS / 2 - HAMMER.headSize.y / 2, 0);
  hammer.add(helve, head);

  // Reservoir, tail race and the gate.
  const tank = (area: { x0: number; x1: number; z0: number; z1: number; floorY: number }, height: number): { group: Group; front: Mesh } => {
    const t = WALL.thickness;
    const w = area.x1 - area.x0;
    const d = area.z1 - area.z0;
    const group = new Group();
    const floor = box(w + 2 * t, t, d + 2 * t, "wood");
    floor.position.set(area.x0 + w / 2, area.floorY - t / 2, 0);
    const wall = (sx: number, sz: number, x: number, z: number): Mesh => {
      const m = box(sx, height, sz, "glass");
      m.position.set(x, area.floorY + height / 2, z);
      return m;
    };
    const front = wall(w + 2 * t, t, area.x0 + w / 2, area.z1 + t / 2);
    group.add(floor, front, wall(w + 2 * t, t, area.x0 + w / 2, area.z0 - t / 2), wall(t, d, area.x0 - t / 2, (area.z0 + area.z1) / 2), wall(t, d, area.x1 + t / 2, (area.z0 + area.z1) / 2));
    return { group, front };
  };
  const upper = tank(UPPER_TANK, WALL.upperHeight);
  const tail = tank(TAIL_TANK, WALL.tailHeight);
  const gate = box(0.012, 0.09, 2 * FLUME.halfWidth, "steel");
  gate.position.set(FLUME.outlet.x + 0.012, FLUME.outlet.y - 0.005, 0);

  // The flume: a trough from the reservoir's outlet to the lip, with a lid.
  const flume = new Group();
  const slope = Math.atan2(FLUME.lip.y - FLUME.outlet.y, FLUME.lip.x - FLUME.outlet.x);
  const flumeLength = Math.hypot(FLUME.lip.x - FLUME.outlet.x, FLUME.lip.y - FLUME.outlet.y);
  const trough = new Group();
  trough.position.set((FLUME.outlet.x + FLUME.lip.x) / 2, (FLUME.outlet.y + FLUME.lip.y) / 2, 0);
  trough.rotation.z = slope;
  const flumeFloor = box(flumeLength, 0.015, 2 * FLUME.halfWidth + 0.03, "wood");
  flumeFloor.position.y = -0.03;
  const flumeSide = (z: number): Mesh => {
    const side = box(flumeLength, 0.08, 0.015, "wood");
    side.position.set(0, 0.01, z);
    return side;
  };
  const lid = box(flumeLength, 0.01, 2 * FLUME.halfWidth + 0.03, "glass");
  lid.position.y = 0.06;
  trough.add(flumeFloor, flumeSide(FLUME.halfWidth + 0.0075), flumeSide(-FLUME.halfWidth - 0.0075), lid);
  flume.add(trough);

  // The return pipe from the tail race back up to the reservoir.
  const returnPipe = new Group();
  for (let k = 1; k < PIPE.length; k++) {
    const segment = new Mesh(new CylinderGeometry(PIPE_RADIUS, PIPE_RADIUS, 1, 14, 1, true), materials.get("glass"));
    place(segment, PIPE[k - 1] as Vec3, PIPE[k] as Vec3);
    returnPipe.add(segment);
  }

  const waterMesh = new WaterMesh(model.water, materials.get("glass"), WATER.radius);

  root.add(frame, anvil, spin, hammer, upper.group, tail.group, gate, flume, returnPipe, waterMesh.mesh);

  ctx.part("wheel", wheel);
  ctx.part("buckets", buckets);
  ctx.part("axle", axle);
  ctx.part("camDrum", camDrum);
  ctx.part("helve", helve);
  ctx.part("hammerHead", head);
  ctx.part("anvil", anvil);
  ctx.part("flume", flume);
  ctx.part("gate", gate);
  ctx.part("upperTank", upper.group);
  ctx.part("tailRace", tail.group);
  ctx.part("water", waterMesh.mesh);
  ctx.part("returnPipe", returnPipe);
  ctx.part("frame", frame);

  let builtLobes = model.lobes;
  let lastStrikes = model.strikes;
  let roar: LoopHandle | null = null;

  return {
    root,
    sync() {
      if (model.lobes !== builtLobes) {
        builtLobes = model.lobes;
        const next = new Mesh(camGeometry(builtLobes), materials.get("brass"));
        next.position.z = HAMMER.z;
        next.castShadow = true;
        next.receiveShadow = true;
        camDrum.remove(camMesh);
        camMesh.geometry.dispose();
        camMesh = next;
        camDrum.add(camMesh);
      }
      model.placeCarried();
      waterMesh.sync();
      spin.rotation.z = -model.wheelAngle;
      hammer.rotation.z = model.hammerAngle;
      gate.position.y = FLUME.outlet.y - 0.005 + GATE_TRAVEL * model.gate;

      // Sound follows the motion: a clank for every strike on the anvil, a rumble while the wheel turns.
      const strikes = model.strikes;
      if (strikes > lastStrikes && ctx.state.playing) {
        const speed = model.metrics.strikeSpeed as number;
        ctx.audio.impulse(anvil, { preset: "clank", pitch: 0.8 + 0.1 * Math.min(speed, 3), gain: Math.min(1, 0.4 + 0.2 * speed) });
      }
      lastStrikes = strikes;
      const speed = model.metrics.wheelSpeed as number;
      if (ctx.state.playing && speed > 0.02) {
        const options = { rate: Math.min(2, speed), gain: 0.25 };
        if (roar === null) roar = ctx.audio.loop(spin, { preset: "roll", ...options });
        else roar.update(options);
      } else if (roar !== null) {
        roar.stop();
        roar = null;
      }
    },
    setCutaway(on) {
      lid.visible = !on;
      upper.front.visible = !on;
      tail.front.visible = !on;
    },
  };
}
