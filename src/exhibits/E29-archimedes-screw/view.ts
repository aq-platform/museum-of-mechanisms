import { BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, Mesh, Quaternion, Shape, Vector3 } from "three";
import type { LoopHandle } from "../../audio/engine";
import type { ExhibitView, ViewContext } from "../types";
import {
  BASE,
  GEARS,
  GEAR_AXIAL_OFFSET,
  GEAR_CENTRE_DISTANCE,
  LOWER_TANK,
  SCREW,
  WALL,
  WATER,
  troughPoint,
} from "./geometry";
import type { Vec3 } from "./geometry";
import type { ScrewModel } from "./model";
import { WaterMesh } from "./water-view";

const PIPE_RADIUS = 0.022;
const SEGMENTS_PER_TURN = 28;

/** A flat helical ribbon from the shaft to the rim, wound once per pitch about the +x axis, drawn on both faces. */
function helixGeometry(): BufferGeometry {
  const turns = SCREW.length / SCREW.pitch;
  const steps = Math.ceil(turns * SEGMENTS_PER_TURN);
  const positions: number[] = [];
  const index: number[] = [];
  for (let k = 0; k <= steps; k++) {
    const s = (k / steps) * SCREW.length;
    const psi = (2 * Math.PI * s) / SCREW.pitch;
    for (const r of [SCREW.shaftRadius, SCREW.outerRadius]) positions.push(s, r * Math.cos(psi), r * Math.sin(psi));
  }
  for (let k = 0; k < steps; k++) {
    const a = 2 * k;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * A spur gear lying in the local y-z plane, thickness along x, centred on its axis. A tooth points along local +z at
 * rotation.x = 0, and rotating the mesh about x by b turns the gear by -b in the tooth angle measured from +z toward +y.
 */
function gearGeometry(teeth: number): BufferGeometry {
  const pitchRadius = (teeth * GEARS.module) / 2;
  const tip = pitchRadius + GEARS.module;
  const root = pitchRadius - 1.2 * GEARS.module;
  const step = (2 * Math.PI) / teeth;
  const shape = new Shape();
  for (let k = 0; k < teeth; k++) {
    const c = k * step;
    const corners: [number, number][] = [
      [c - 0.5 * step, root],
      [c - 0.18 * step, tip],
      [c + 0.18 * step, tip],
      [c + 0.5 * step, root],
    ];
    corners.forEach(([angle, radius], n) => {
      const x = radius * Math.cos(angle);
      const y = radius * Math.sin(angle);
      if (k === 0 && n === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
  }
  const g = new ExtrudeGeometry(shape, { depth: GEARS.thickness, bevelEnabled: false });
  g.translate(0, 0, -GEARS.thickness / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

/** A glass-walled tank, floor top at local y = 0, x from 0 to `width`, z centred. */
function tank(ctx: ViewContext, width: number, depth: number, height: number): { group: Group; front: Mesh[] } {
  const t = WALL.thickness;
  const group = new Group();
  const floor = new Mesh(new BoxGeometry(width + 2 * t, t, depth + 2 * t), ctx.materials.get("wood"));
  floor.position.set(width / 2, -t / 2, 0);
  const wall = (w: number, d: number, x: number, z: number): Mesh => {
    const m = new Mesh(new BoxGeometry(w, height, d), ctx.materials.get("glass"));
    m.position.set(x, height / 2, z);
    return m;
  };
  const front = wall(width + 2 * t, t, width / 2, depth / 2 + t / 2);
  group.add(floor, front, wall(width + 2 * t, t, width / 2, -depth / 2 - t / 2), wall(t, depth, -t / 2, 0), wall(t, depth, width + t / 2, 0));
  return { group, front: [front] };
}

const UP = new Vector3(0, 1, 0);

/** Stands a unit-height cylinder on the segment a-b. */
function place(mesh: Mesh, a: Vec3, b: Vec3): void {
  const from = new Vector3(a.x, a.y, a.z);
  const to = new Vector3(b.x, b.y, b.z);
  const d = to.clone().sub(from);
  mesh.position.copy(from).addScaledVector(d, 0.5);
  mesh.scale.set(1, d.length(), 1);
  mesh.quaternion.copy(new Quaternion().setFromUnitVectors(UP, d.normalize()));
}

export function createView(ctx: ViewContext, model: ScrewModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();
  const L = SCREW.length;
  const gearX = L + GEAR_AXIAL_OFFSET;

  // Base and posts.
  const support = new Group();
  const plate = new Mesh(new BoxGeometry(2 * BASE.halfWidth - 0.02, BASE.thickness, 2 * BASE.halfDepth), materials.get("wood"));
  plate.position.y = BASE.thickness / 2;
  const post = (): Mesh => new Mesh(new BoxGeometry(0.03, 1, 0.03), materials.get("wood"));
  const cradle = post();
  const trayPosts = [post(), post()];
  support.add(plate, cradle, ...trayPosts);

  // Lower tank, fixed.
  const lowerWidth = LOWER_TANK.x1 - LOWER_TANK.x0;
  const lower = tank(ctx, lowerWidth, LOWER_TANK.z1 - LOWER_TANK.z0, WALL.lowerHeight);
  lower.group.position.set(LOWER_TANK.x0, LOWER_TANK.floorY, 0);

  // Upper tank follows the tilt.
  const upperWidth = model.upperTank.x1 - model.upperTank.x0;
  const upper = tank(ctx, upperWidth, model.upperTank.z1 - model.upperTank.z0, WALL.upperHeight);

  // The screw: an axis group tilted about the lower end, x along the axis.
  const axis = new Group();
  const spin = new Group();
  const flight = new Mesh(helixGeometry(), materials.get("brass"));
  const shaft = new Mesh(new CylinderGeometry(SCREW.shaftRadius, SCREW.shaftRadius, L + 0.36, 16).rotateZ(-Math.PI / 2).translate((L + 0.36) / 2 - 0.08, 0, 0), materials.get("steel"));
  spin.add(flight, shaft);
  const trough = new Mesh(new CylinderGeometry(SCREW.troughRadius, SCREW.troughRadius, L, 28, 1, true, 0, Math.PI).rotateZ(-Math.PI / 2).translate(L / 2, 0, 0), materials.get("glass"));

  // Gears at the top end, and the crank on the larger one.
  const screwGear = new Mesh(gearGeometry(GEARS.screwTeeth), materials.get("brass"));
  screwGear.position.x = gearX;
  const crankGear = new Mesh(gearGeometry(GEARS.crankTeeth), materials.get("brass"));
  const crankHub = new Group();
  crankHub.position.set(gearX, 0, GEAR_CENTRE_DISTANCE);
  const crankShaft = new Mesh(new CylinderGeometry(0.012, 0.012, 0.12, 12).rotateZ(-Math.PI / 2).translate(0.03, 0, 0), materials.get("steel"));
  const gears = new Group();
  const crank = new Group();
  const arm = new Mesh(new BoxGeometry(0.012, 0.012, 0.11), materials.get("steel"));
  arm.position.set(0.035, 0, 0.055);
  const knob = new Mesh(new CylinderGeometry(0.016, 0.016, 0.06, 14).rotateZ(-Math.PI / 2), materials.get("wood"));
  knob.position.set(0.065, 0, 0.11);
  crank.add(arm, knob);
  crankHub.add(crankGear, crank);
  const plateBracket = new Mesh(new BoxGeometry(0.008, 0.07, 0.17), materials.get("steel"));
  plateBracket.position.set(gearX + 0.03, 0, 0.05);
  const bracketBar = new Mesh(new BoxGeometry(0.31, 0.014, 0.014), materials.get("steel"));
  bracketBar.position.set(L + 0.1, 0, 0.125);
  gears.add(screwGear, crankHub, crankShaft, plateBracket, bracketBar);
  crankShaft.position.set(gearX, 0, GEAR_CENTRE_DISTANCE);
  axis.add(spin, trough, gears);

  // Return pipe: from the upper tank's outlet, a short drop and then a gentle slope back over the lower tank.
  const pipeDrop = new Mesh(new CylinderGeometry(PIPE_RADIUS, PIPE_RADIUS, 1, 14, 1, true), materials.get("glass"));
  const pipeRun = new Mesh(new CylinderGeometry(PIPE_RADIUS, PIPE_RADIUS, 1, 14, 1, true), materials.get("glass"));
  const returnPipe = new Group();
  returnPipe.add(pipeDrop, pipeRun);

  /** Where the scoop sounds: the foot of the screw. */
  const foot = new Group();
  root.add(foot);
  const waterMesh = new WaterMesh(model.water, materials.get("glass"), WATER.radius);

  root.add(support, lower.group, upper.group, axis, returnPipe, waterMesh.mesh);

  ctx.part("screw", flight);
  ctx.part("shaft", shaft);
  ctx.part("trough", trough);
  ctx.part("lowerTank", lower.group);
  ctx.part("upperTank", upper.group);
  ctx.part("water", waterMesh.mesh);
  ctx.part("returnPipe", returnPipe);
  ctx.part("gears", gears);
  ctx.part("crank", crank);
  ctx.part("support", support);

  // Everything that depends on the tilt and the depth of the foot.
  let placedTilt = Number.NaN;
  let placedImmersion = Number.NaN;
  const arrange = (): void => {
    if (model.tilt === placedTilt && model.immersion === placedImmersion) return;
    placedTilt = model.tilt;
    placedImmersion = model.immersion;
    const layout = model.layout;
    axis.position.set(layout.pivot.x, layout.pivot.y, 0);
    axis.rotation.z = layout.tilt;
    foot.position.set(layout.pivot.x, layout.pivot.y, 0);
    upper.group.position.set(layout.upper.x0, layout.upper.floorY, 0);
    const standHeight = (top: number): number => Math.max(0.01, top - BASE.thickness);
    const cradleTop = troughPoint(layout, 0.65, SCREW.troughRadius + 0.02);
    cradle.position.set(cradleTop.x, BASE.thickness + standHeight(cradleTop.y) / 2, 0);
    cradle.scale.y = standHeight(cradleTop.y);
    trayPosts.forEach((p, n) => {
      const h = standHeight(layout.upper.floorY);
      p.position.set(layout.upper.x1 - 0.05, BASE.thickness + h / 2, n === 0 ? -0.19 : 0.19);
      p.scale.y = h;
    });
    const [outlet, bend, end] = layout.pipe;
    place(pipeDrop, outlet, bend);
    place(pipeRun, bend, end);
  };
  arrange();

  let lastTurns = Math.floor(model.turns);
  let hum: LoopHandle | null = null;

  return {
    root,
    sync() {
      arrange();
      model.placeCarried();
      waterMesh.sync();
      spin.rotation.x = -model.angle;
      screwGear.rotation.x = -model.angle;
      crankHub.rotation.x = -model.crankAngle - Math.PI / GEARS.crankTeeth;

      // Sound follows the motion: a scoop each turn at the foot, a hum while the gears turn.
      const turns = Math.floor(model.turns);
      if (turns > lastTurns && ctx.state.playing) ctx.audio.impulse(foot, { preset: "tick", pitch: 0.6, gain: 0.6 });
      lastTurns = turns;
      if (ctx.state.playing) {
        const rate = (model.crankSpeed * 2) / 6;
        if (hum === null) hum = ctx.audio.loop(gears, { preset: "whir", rate, gain: 0.25 });
        else hum.update({ rate, gain: 0.25 });
      } else if (hum !== null) {
        hum.stop();
        hum = null;
      }
    },
    setCutaway(on) {
      trough.visible = !on;
      for (const w of [...lower.front, ...upper.front]) w.visible = !on;
    },
  };
}
