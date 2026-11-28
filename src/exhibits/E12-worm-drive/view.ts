import { BoxGeometry, CylinderGeometry, Group, Mesh, TubeGeometry, Vector3 } from "three";
import type { Material } from "three";
import { Curve } from "three";
import { Gear } from "../../lib/parts/gear";
import { createShaft } from "../../lib/parts/rods";
import type { ExhibitView, ViewContext } from "../types";
import { MODULE, WHEEL_TEETH, WORM_QUOTIENT } from "./model";
import type { WormDriveModel } from "./model";

const PITCH_RADIUS = (WORM_QUOTIENT * MODULE) / 2;
/** Radius of the worm's root cylinder; the thread rises from it to the tip at pitch radius + one module. */
const CORE_RADIUS = PITCH_RADIUS - 1.25 * MODULE;
const THREAD_RADIUS = 0.015;
const WORM_HALF_LENGTH = 0.45;
const WHEEL_RADIUS = (WHEEL_TEETH * MODULE) / 2;
const WHEEL_Y = 0.94;
/** The wheel's pitch circle touches the worm's pitch cylinder. */
const WORM_Y = WHEEL_Y - WHEEL_RADIUS - PITCH_RADIUS;
const BLOCK_X = WORM_HALF_LENGTH + 0.08;
const SAMPLES_PER_TURN = 28;

/** A right-handed helix along x of the given lead, starting at the top (+y) of the worm at x = start. */
class Helix extends Curve<Vector3> {
  constructor(
    private readonly radius: number,
    private readonly lead: number,
    private readonly start: number,
    private readonly turns: number,
  ) {
    super();
  }

  override getPoint(t: number, target: Vector3 = new Vector3()): Vector3 {
    const phi = 2 * Math.PI * this.turns * t;
    return target.set(this.start + (this.lead * phi) / (2 * Math.PI), this.radius * Math.cos(phi), this.radius * Math.sin(phi));
  }
}

/** The thread of an N-start worm: N helices of lead N·π·module, a crest of the first meeting the top at x = 0. */
function threadMeshes(starts: number, material: Material): Mesh[] {
  const lead = starts * Math.PI * MODULE;
  const turns = (2 * WORM_HALF_LENGTH) / lead;
  const out: Mesh[] = [];
  for (let k = 0; k < starts; k++) {
    // Start k sits k/N of a lead along, so rotating the whole worm by 2π/N brings the next thread to the same place.
    const offset = (k * lead) / starts;
    const first = offset + lead * Math.ceil((-WORM_HALF_LENGTH - offset) / lead);
    const curve = new Helix(CORE_RADIUS + THREAD_RADIUS * 0.6, lead, first, (WORM_HALF_LENGTH - first) / lead);
    const segments = Math.max(16, Math.ceil(turns * SAMPLES_PER_TURN));
    const mesh = new Mesh(new TubeGeometry(curve, segments, THREAD_RADIUS, 8, false), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    out.push(mesh);
  }
  return out;
}

export function createView(ctx: ViewContext, model: WormDriveModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  const base = new Mesh(new BoxGeometry(1.5, 0.08, 0.76), materials.get("wood"));
  base.position.y = 0.04;
  const backplate = new Mesh(new BoxGeometry(1.3, 1.3, 0.04), materials.get("wood"));
  backplate.position.set(0, 0.65, -0.32);

  // The worm turns about the x axis; it is a core cylinder and N thread helices.
  const worm = new Group();
  const core = new Mesh(new CylinderGeometry(CORE_RADIUS, CORE_RADIUS, 2 * WORM_HALF_LENGTH, 40), materials.get("steel"));
  core.rotation.z = Math.PI / 2;
  const threads = new Group();
  worm.add(core, threads);
  const wormShaft = new Mesh(new CylinderGeometry(0.03, 0.03, 1.16, 20), materials.get("steel"));
  wormShaft.rotation.z = Math.PI / 2;
  wormShaft.castShadow = true;
  wormShaft.receiveShadow = true;
  const wormSpin = new Group();
  wormSpin.position.y = WORM_Y;
  wormSpin.add(worm, wormShaft);

  const wheel = new Gear({ teeth: WHEEL_TEETH, module: MODULE }, materials.get("brass"), { thickness: 0.1, bore: 0.03 });
  wheel.mesh.position.set(0, WHEEL_Y, 0);
  const wheelShaft = createShaft(0.6, 0.025, materials.get("steel"));
  wheelShaft.position.set(0, WHEEL_Y, -0.02);

  // Hidden in the bearing blocks until the cutaway: collars that carry the worm's end thrust.
  const blocks = new Group();
  const thrust = new Group();
  thrust.position.y = WORM_Y;
  for (const side of [-1, 1]) {
    const block = new Mesh(new BoxGeometry(0.12, 0.3, 0.3), materials.get("wood"));
    block.position.set(side * BLOCK_X, WORM_Y, 0);
    blocks.add(block);
    const collar = new Mesh(new CylinderGeometry(0.07, 0.07, 0.025, 24), materials.get("brass"));
    collar.rotation.z = Math.PI / 2;
    collar.position.x = side * (BLOCK_X - 0.025);
    const key = new Mesh(new BoxGeometry(0.03, 0.03, 0.03), materials.get("steel"));
    key.position.set(side * (BLOCK_X - 0.025), 0.07, 0);
    thrust.add(collar, key);
  }
  thrust.visible = false;

  const casing = new Mesh(new BoxGeometry(1.5, 1.3, 0.76), materials.get("glass"));
  casing.position.set(0, 0.73, 0);

  root.add(base, backplate, wormSpin, wheel.mesh, wheelShaft, blocks, thrust, casing);

  ctx.part("worm", worm);
  ctx.part("wheel", wheel.mesh);
  ctx.part("wormShaft", wormShaft);
  ctx.part("wheelShaft", wheelShaft);
  ctx.part("bearingBlocks", blocks);
  ctx.part("thrustBearing", thrust);
  ctx.part("casing", casing);

  const whir = ctx.audio.loop(wormSpin, { preset: "whir", rate: 0, gain: 0 });
  let shownStarts = 0;
  let lastTooth = Math.floor(wheel.angle / wheel.dimensions.toothPitch);
  let lastPush = Math.floor(model.teethPushed);

  const sync = (): void => {
    if (model.starts !== shownStarts) {
      shownStarts = model.starts;
      for (const t of [...threads.children]) {
        threads.remove(t);
        (t as Mesh).geometry.dispose();
      }
      threads.add(...threadMeshes(shownStarts, materials.get("brass")));
    }
    wormSpin.rotation.x = model.wormAngle;
    thrust.rotation.x = model.wormAngle;
    wheel.setAngle(model.wheelAngle);

    const tooth = Math.floor(model.wheelAngle / wheel.dimensions.toothPitch);
    if (tooth !== lastTooth && ctx.state.playing) ctx.audio.impulse(wheel.mesh, { preset: "tick", pitch: 0.8 + 0.2 * shownStarts, gain: 0.5 });
    lastTooth = tooth;
    // A wheel that is pushed against the lock cannot move: each tooth's worth of push ends in a clank from the worm.
    const push = Math.floor(model.teethPushed);
    if (push !== lastPush && ctx.state.playing) ctx.audio.impulse(wormSpin, { preset: "clank", pitch: 0.7, gain: 0.5 });
    lastPush = push;
    const turning = ctx.state.playing && model.drive === "worm";
    whir.update({ rate: turning ? model.inputSpeed / 8 : 0, gain: turning ? 0.12 : 0 });
  };
  sync();

  return {
    root,
    sync,
    setCutaway(on) {
      casing.visible = !on;
      blocks.visible = !on;
      thrust.visible = on;
    },
  };
}
