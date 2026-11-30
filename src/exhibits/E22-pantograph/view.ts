import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import type { Material } from "three";
import type { ExhibitView, Point2, ViewContext } from "../types";
import type { PantographModel } from "./model";
import { PIVOT } from "./model";

const BAR_LOW = 0.1;
const BAR_HIGH = 0.14;
const SIGHT_HEIGHT = 0.2;
const MAX_SEGMENTS = 1500;
const INK_UNIT = 0.001;

/** A bar is a unit box stretched along x between two joints. */
interface Bar {
  readonly mesh: Mesh;
  /** Lays the bar between `a` and `b` (table coordinates) at height `y`. */
  lay(a: Point2, b: Point2, y: number): void;
}

export function createView(ctx: ViewContext, model: PantographModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();
  const steel = materials.get("steel");
  const brass = materials.get("brass");
  const unit = new BoxGeometry(1, 1, 1);
  // A tiny box, so the empty ink meshes add nothing to the exhibit's bounds: instances scale it up.
  const inkUnit = new BoxGeometry(INK_UNIT, INK_UNIT, INK_UNIT);

  const makeBar = (material: Material, width: number, height: number): Bar => {
    const mesh = new Mesh(unit, material);
    return {
      mesh,
      lay(a, b, y) {
        mesh.position.set((a.x + b.x) / 2, y, (a.y + b.y) / 2);
        mesh.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
        mesh.scale.set(Math.max(1e-4, Math.hypot(b.x - a.x, b.y - a.y)), height, width);
      },
    };
  };
  const pin = (radius: number, height: number, material: Material): Mesh => new Mesh(new CylinderGeometry(radius, radius, height, 14), material);

  const board = new Mesh(new BoxGeometry(1.7, 0.03, 1.7), materials.get("wood"));
  board.position.y = 0.015;

  const armA = makeBar(brass, 0.03, 0.02);
  const armB = makeBar(brass, 0.03, 0.02);
  const armC = makeBar(brass, 0.03, 0.02);
  const armD = makeBar(brass, 0.03, 0.02);
  const smallM = makeBar(steel, 0.016, 0.014);
  const smallN = makeBar(steel, 0.016, 0.014);
  const longArm = new Group().add(armA.mesh);
  const returnArm = new Group().add(armB.mesh);
  const pencilArm = new Group().add(armC.mesh, armD.mesh);
  const tracerArm = new Group().add(smallM.mesh, smallN.mesh);

  const pivot = pin(0.04, 0.2, steel);
  pivot.position.set(PIVOT.x, 0.1, PIVOT.y);
  const hingeJ = pin(0.022, 0.1, steel);
  const hingeQ = pin(0.022, 0.1, steel);
  const hingeM = pin(0.014, 0.08, steel);
  const hingeN = pin(0.014, 0.08, steel);
  const hingeP = pin(0.022, 0.1, brass);
  const stylus = new Mesh(new ConeGeometry(0.014, 0.12, 12), steel);
  stylus.rotation.x = Math.PI;
  const pencil = new Mesh(new ConeGeometry(0.018, 0.16, 12), brass);
  pencil.rotation.x = Math.PI;

  // The sight line of the cutaway: stylus, pivot and pencil are collinear.
  const sight = makeBar(steel, 0.006, 0.004);
  sight.mesh.visible = false;

  // Ink: thin bars along the recorded paths.
  const inkOf = (material: Material): InstancedMesh => {
    const ink = new InstancedMesh(inkUnit, material, MAX_SEGMENTS);
    ink.count = 0;
    ink.frustumCulled = false;
    return ink;
  };
  const tracerInk = inkOf(steel);
  const pencilInk = inkOf(brass);

  root.add(board, longArm, returnArm, pencilArm, tracerArm, pivot, hingeJ, hingeQ, hingeM, hingeN, hingeP, stylus, pencil, sight.mesh, tracerInk, pencilInk);

  ctx.part("board", board);
  ctx.part("pivot", pivot);
  ctx.part("longArm", longArm);
  ctx.part("returnArm", returnArm);
  ctx.part("tracerArm", tracerArm);
  ctx.part("pencilArm", pencilArm);
  ctx.part("stylus", stylus);
  ctx.part("pencil", pencil);

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const position = new Vector3();
  const size = new Vector3();
  const up = new Vector3(0, 1, 0);
  const drawInk = (ink: InstancedMesh, points: Float64Array, count: number): void => {
    const stride = Math.max(1, Math.ceil((count - 1) / MAX_SEGMENTS));
    let n = 0;
    for (let i = 0; i + stride < count && n < MAX_SEGMENTS; i += stride) {
      const ax = points[2 * i] as number;
      const az = points[2 * i + 1] as number;
      const bx = points[2 * (i + stride)] as number;
      const bz = points[2 * (i + stride) + 1] as number;
      quaternion.setFromAxisAngle(up, -Math.atan2(bz - az, bx - ax));
      position.set((ax + bx) / 2, 0.034, (az + bz) / 2);
      size.set(Math.max(1e-4, Math.hypot(bx - ax, bz - az)) / INK_UNIT, 0.004 / INK_UNIT, 0.006 / INK_UNIT);
      ink.setMatrixAt(n++, matrix.compose(position, quaternion, size));
    }
    ink.count = n;
    ink.instanceMatrix.needsUpdate = true;
  };

  let drawnCount = -1;
  let drawnScale = 0;
  let lastTicks = model.ticks;
  let lastCopies = model.copies;
  const loop = ctx.audio.loop(pencil, { preset: "whir", rate: 1, gain: 0 });

  const sync = (): void => {
    const j = model.joints;
    armA.lay(PIVOT, j.j, BAR_LOW);
    armB.lay(PIVOT, j.q, BAR_HIGH);
    armC.lay(j.j, j.pencil, BAR_HIGH);
    armD.lay(j.q, j.pencil, BAR_LOW);
    smallM.lay(j.m, j.tracer, BAR_HIGH);
    smallN.lay(j.n, j.tracer, BAR_LOW);
    sight.lay(PIVOT, j.pencil, SIGHT_HEIGHT);
    hingeJ.position.set(j.j.x, 0.09, j.j.y);
    hingeQ.position.set(j.q.x, 0.09, j.q.y);
    hingeM.position.set(j.m.x, 0.09, j.m.y);
    hingeN.position.set(j.n.x, 0.09, j.n.y);
    hingeP.position.set(j.pencil.x, 0.09, j.pencil.y);
    stylus.position.set(j.tracer.x, 0.1, j.tracer.y);
    pencil.position.set(j.pencil.x, 0.12, j.pencil.y);

    const trace = model.trace;
    if (trace.count !== drawnCount || model.scale !== drawnScale) {
      drawInk(tracerInk, trace.tracer, trace.count);
      drawInk(pencilInk, trace.pencil, trace.count);
      drawnCount = trace.count;
      drawnScale = model.scale;
    }

    const moving = ctx.state.playing && model.ticks !== lastTicks;
    if (moving) ctx.audio.impulse(stylus, { preset: "tick", pitch: 0.8 + model.scale / 10, gain: 0.5 });
    if (ctx.state.playing && model.copies !== lastCopies) ctx.audio.impulse(pencil, { preset: "chime", gain: 0.6 });
    lastTicks = model.ticks;
    lastCopies = model.copies;
    loop.update({ gain: moving ? 0.3 : 0, rate: 0.6 + ctx.state.speed * 0.4 });
  };
  sync();

  return {
    root,
    sync,
    setCutaway(on) {
      sight.mesh.visible = on;
    },
  };
}
