import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, Sphere, SphereGeometry, Vector3 } from "three";
import type { BufferGeometry, Material } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { BARS, EDGE_COUNT, HUB_COUNT, PIVOT_BASE, TOPOLOGY } from "./model";
import type { Bar, HobermanModel } from "./model";

/** Height of the sphere's centre above the plinth top, metres. */
const CENTRE_HEIGHT = 1.5;
const DRUM_HEIGHT = 0.5;
const CRANK_AXIS_HEIGHT = 0.14;
/** The visible rod is this long; the crank's throw scales with it so the drawn slider-crank is the model's. */
const ROD_LENGTH = 0.19;
const OFFSET = 0.008;

const m4 = new Matrix4();
const px = new Vector3();
const ax = new Vector3();
const ay = new Vector3();
const az = new Vector3();
const scale = new Vector3();

function instanced(geometry: BufferGeometry, material: Material, count: number): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  mesh.boundingSphere = new Sphere(new Vector3(), 2);
  return mesh;
}

function put(mesh: InstancedMesh, index: number): void {
  m4.makeBasis(ax, ay, az);
  m4.scale(scale);
  m4.setPosition(px);
  mesh.setMatrixAt(index, m4);
}

export function createView(ctx: ViewContext, model: HobermanModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  const sphere = new Group();
  sphere.position.y = CENTRE_HEIGHT;
  root.add(sphere);

  const struts = instanced(new BoxGeometry(1, 0.03, 0.012), materials.get("steel"), BARS.long.length);
  const links = instanced(new BoxGeometry(1, 0.026, 0.012), materials.get("brass"), BARS.short.length);
  const hubs = instanced(new SphereGeometry(0.04, 12, 8), materials.get("brass"), HUB_COUNT);
  const pivots = instanced(new CylinderGeometry(0.018, 0.018, 0.04, 10), materials.get("brass"), EDGE_COUNT);
  sphere.add(struts, links, hubs, pivots);

  const mast = new Mesh(new CylinderGeometry(0.025, 0.025, CENTRE_HEIGHT - DRUM_HEIGHT, 12), materials.get("steel"));
  mast.position.y = (CENTRE_HEIGHT + DRUM_HEIGHT) / 2;
  const core = new Mesh(new SphereGeometry(0.055, 14, 10), materials.get("brass"));
  core.position.y = CENTRE_HEIGHT;
  const collar = new Mesh(new CylinderGeometry(0.05, 0.05, 0.035, 16), materials.get("brass"));
  const drum = new Mesh(new CylinderGeometry(0.3, 0.3, DRUM_HEIGHT, 28), materials.get("steel"));
  drum.position.y = DRUM_HEIGHT / 2;

  // The drive inside the drum: crank disc and arm turning about a horizontal axis, a rod, a crosshead on the mast line.
  const crank = new Group();
  crank.position.set(0, CRANK_AXIS_HEIGHT, 0);
  const disc = new Mesh(new CylinderGeometry(0.05, 0.05, 0.03, 18), materials.get("brass"));
  disc.rotation.x = Math.PI / 2;
  const arm = new Mesh(new BoxGeometry(0.03, 1, 0.025), materials.get("brass"));
  crank.add(disc, arm);
  const rod = new Mesh(new BoxGeometry(0.02, 1, 0.02), materials.get("steel"));
  rod.position.z = 0.03;
  const crosshead = new Mesh(new BoxGeometry(0.09, 0.06, 0.07), materials.get("brass"));
  const drive = new Group();
  drive.add(crank, rod, crosshead);

  root.add(mast, core, collar, drum, drive);

  ctx.part("strut", struts);
  ctx.part("link", links);
  ctx.part("hub", hubs);
  ctx.part("pivot", pivots);
  ctx.part("crank", crank);
  ctx.part("rod", rod);
  ctx.part("drum", drum);
  ctx.part("mast", mast);
  ctx.part("collar", collar);

  /** Puts a bar's box between joints `a` and `b`, thin in the direction `t` across the edge's plane. */
  const placeBar = (mesh: InstancedMesh, index: number, bar: Bar, joints: Float64Array): void => {
    const a = bar.a * 3;
    const b = bar.b * 3;
    const dx = joints[b]! - joints[a]!;
    const dy = joints[b + 1]! - joints[a + 1]!;
    const dz = joints[b + 2]! - joints[a + 2]!;
    const length = Math.hypot(dx, dy, dz);
    ax.set(dx / length, dy / length, dz / length);
    const e = bar.edge * 3;
    // t = axis × normal, across the edge's plane.
    const tx = TOPOLOGY.axes[e + 1]! * TOPOLOGY.normals[e + 2]! - TOPOLOGY.axes[e + 2]! * TOPOLOGY.normals[e + 1]!;
    const ty = TOPOLOGY.axes[e + 2]! * TOPOLOGY.normals[e]! - TOPOLOGY.axes[e]! * TOPOLOGY.normals[e + 2]!;
    const tz = TOPOLOGY.axes[e]! * TOPOLOGY.normals[e + 1]! - TOPOLOGY.axes[e + 1]! * TOPOLOGY.normals[e]!;
    az.set(tx, ty, tz);
    ay.crossVectors(az, ax);
    px.set(
      (joints[a]! + joints[b]!) / 2 + tx * OFFSET * bar.side,
      (joints[a + 1]! + joints[b + 1]!) / 2 + ty * OFFSET * bar.side,
      (joints[a + 2]! + joints[b + 2]!) / 2 + tz * OFFSET * bar.side,
    );
    scale.set(length, 1, 1);
    put(mesh, index);
  };

  let drawnRadius = -1;
  const drawSphere = (): void => {
    const joints = model.joints();
    BARS.long.forEach((bar, i) => placeBar(struts, i, bar, joints));
    BARS.short.forEach((bar, i) => placeBar(links, i, bar, joints));
    ax.set(1, 0, 0);
    ay.set(0, 1, 0);
    az.set(0, 0, 1);
    scale.set(1, 1, 1);
    for (let h = 0; h < HUB_COUNT; h++) {
      px.set(joints[h * 3]!, joints[h * 3 + 1]!, joints[h * 3 + 2]!);
      put(hubs, h);
    }
    for (let e = 0; e < EDGE_COUNT; e++) {
      const o = (PIVOT_BASE + e) * 3;
      px.set(joints[o]!, joints[o + 1]!, joints[o + 2]!);
      // The pin runs across the edge's plane: its cylinder axis (y) is t.
      const n = e * 3;
      const tx = TOPOLOGY.axes[n + 1]! * TOPOLOGY.normals[n + 2]! - TOPOLOGY.axes[n + 2]! * TOPOLOGY.normals[n + 1]!;
      const ty = TOPOLOGY.axes[n + 2]! * TOPOLOGY.normals[n]! - TOPOLOGY.axes[n]! * TOPOLOGY.normals[n + 2]!;
      const tz = TOPOLOGY.axes[n]! * TOPOLOGY.normals[n + 1]! - TOPOLOGY.axes[n + 1]! * TOPOLOGY.normals[n]!;
      ay.set(tx, ty, tz);
      ax.set(TOPOLOGY.axes[n]!, TOPOLOGY.axes[n + 1]!, TOPOLOGY.axes[n + 2]!);
      az.crossVectors(ax, ay);
      put(pivots, e);
    }
    for (const mesh of [struts, links, hubs, pivots]) mesh.instanceMatrix.needsUpdate = true;
  };

  const drawDrive = (): void => {
    const phi = model.crankAngle;
    const throwLength = model.crankThrow * ROD_LENGTH;
    const pinX = throwLength * Math.sin(phi);
    const pinY = CRANK_AXIS_HEIGHT + throwLength * Math.cos(phi);
    const crossY = pinY + Math.sqrt(ROD_LENGTH * ROD_LENGTH - pinX * pinX);
    arm.scale.y = throwLength;
    arm.position.set(pinX / 2, (throwLength * Math.cos(phi)) / 2, 0.012);
    arm.rotation.z = -phi;
    rod.scale.y = ROD_LENGTH;
    rod.position.set(pinX / 2, (pinY + crossY) / 2, 0.03);
    rod.rotation.z = Math.atan2(pinX, crossY - pinY);
    crosshead.position.set(0, crossY, 0);
    collar.position.y = DRUM_HEIGHT + 0.1 + (crossY - CRANK_AXIS_HEIGHT - ROD_LENGTH * (1 - model.crankThrow));
    drawnRadius = model.hubRadius;
  };

  let lastTick = Math.floor(model.crankAngle / (Math.PI / 6));
  let lastDeadCentre = Math.floor(model.crankAngle / Math.PI);
  return {
    root,
    sync() {
      if (model.hubRadius !== drawnRadius) {
        drawSphere();
        drawDrive();
      }
      const tick = Math.floor(model.crankAngle / (Math.PI / 6));
      const dead = Math.floor(model.crankAngle / Math.PI);
      if (dead !== lastDeadCentre) ctx.audio.impulse(core, { preset: "clank", pitch: 1 + 0.3 * (dead % 2), gain: 0.8 });
      else if (tick !== lastTick) ctx.audio.impulse(drum, { preset: "tick", gain: 0.6 });
      lastTick = tick;
      lastDeadCentre = dead;
    },
    setCutaway(on) {
      drum.visible = !on;
    },
  };
}
