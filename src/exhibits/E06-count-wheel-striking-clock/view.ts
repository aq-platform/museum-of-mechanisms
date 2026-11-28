import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3 } from "three";
import { Gear, centerDistance, createRod, createShaft, meshedAngle } from "../../lib/parts";
import type { ExhibitView, ViewContext } from "../types";
import { COUNT_STEPS, HAMMER_LIFT, MOTION_WORK, NOTCHES, PIN_COUNT } from "./model";
import type { CountWheelClockModel } from "./model";

const HALF_PI = Math.PI / 2;

/** Dial and motion work centre, in the plane of the front of the movement. */
const DIAL = { x: -0.4, y: 0.62, radius: 0.34, z: 0.35 };
const COUNT = { x: 0.45, y: 0.36, radius: 0.27, depth: 0.03, z: 0.16 };
const PIN_WHEEL = { x: 0.2, y: 0.9, radius: 0.14, z: 0.1 };
const FLY = { x: 0.6, y: 0.9, z: 0.1 };
const BELL = { x: 0.25, y: 1.13, radius: 0.18 };
const HAMMER_PIVOT = new Vector3(0.6, 1.18, 0);
const HAMMER_LENGTH = 0.15;
const LEVER_PIVOT = new Vector3(0.78, COUNT.y + COUNT.radius + 0.03, 0.16);
const LEVER_LENGTH = LEVER_PIVOT.x - COUNT.x;
/** The lever rises this far (radians) when lifted out of the notch. */
const LEVER_ARC = 0.2;
const GEAR_THICKNESS = 0.012;
const MESH_AXIS = -Math.PI / 6;

/** A plain brass or steel mesh that casts and receives shadows. */
function solid(mesh: Mesh): Mesh {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** The count wheel's outline: a circle with a notch cut after each triangular step number. */
function countWheelGeometry(): ExtrudeGeometry {
  const perStep = 6;
  const samples = COUNT_STEPS * perStep;
  const points: Vector2[] = [];
  for (let i = 0; i < samples; i++) {
    const step = i / perStep;
    const inNotch = NOTCHES.some((n) => Math.abs(step - (n % COUNT_STEPS)) < 0.45 || Math.abs(step - (n % COUNT_STEPS) - COUNT_STEPS) < 0.45);
    const r = inNotch ? COUNT.radius - 0.035 : COUNT.radius;
    const a = (i / samples) * 2 * Math.PI;
    points.push(new Vector2(r * Math.cos(a), r * Math.sin(a)));
  }
  const geometry = new ExtrudeGeometry(new Shape(points), { depth: COUNT.depth, bevelEnabled: false });
  geometry.translate(0, 0, -COUNT.depth / 2);
  return geometry;
}

export function createView(ctx: ViewContext, model: CountWheelClockModel): ExhibitView {
  const brass = ctx.materials.get("brass");
  const steel = ctx.materials.get("steel");
  const wood = ctx.materials.get("wood");
  const glass = ctx.materials.get("glass");
  const root = new Group();

  // Frame: a wooden base, a top plate and four posts.
  const frame = new Group();
  const base = solid(new Mesh(new BoxGeometry(1.76, 0.05, 0.7), wood));
  base.position.y = 0.025;
  const top = solid(new Mesh(new BoxGeometry(1.76, 0.03, 0.7), brass));
  top.position.y = 1.115;
  frame.add(base, top);
  const postGeometry = new CylinderGeometry(0.025, 0.025, 1.04, 16);
  for (const x of [-0.8, 0.8]) {
    for (const z of [-0.3, 0.3]) {
      const post = solid(new Mesh(postGeometry, brass));
      post.position.set(x, 0.57, z);
      frame.add(post);
    }
  }

  // Dial with hour marks and a rim.
  const dial = new Group();
  const face = solid(new Mesh(new CylinderGeometry(DIAL.radius, DIAL.radius, 0.02, 48), wood));
  face.rotation.x = HALF_PI;
  const rim = solid(new Mesh(new TorusGeometry(DIAL.radius, 0.008, 8, 64), brass));
  dial.add(face, rim);
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * 2 * Math.PI;
    const mark = solid(new Mesh(new BoxGeometry(0.02, h % 3 === 0 ? 0.07 : 0.04, 0.006), brass));
    const r = DIAL.radius - (h % 3 === 0 ? 0.06 : 0.045);
    mark.position.set(r * Math.sin(a), r * Math.cos(a), 0.012);
    mark.rotation.z = -a;
    dial.add(mark);
  }
  dial.position.set(DIAL.x, DIAL.y, DIAL.z);

  // Hands, drawn pointing up at twelve and turned by the motion work gears.
  const hands = new Group();
  const minuteHand = new Group();
  const minuteBar = solid(new Mesh(new BoxGeometry(0.014, 0.28, 0.004), steel));
  minuteBar.position.y = 0.13;
  minuteHand.add(minuteBar);
  minuteHand.position.z = 0.04;
  const hourHand = new Group();
  const hourBar = solid(new Mesh(new BoxGeometry(0.024, 0.18, 0.004), steel));
  hourBar.position.y = 0.08;
  hourHand.add(hourBar);
  hourHand.position.z = 0.03;
  const arbor = createRod(new Vector3(0, 0, -0.1), new Vector3(0, 0, 0.04), 0.008, steel);
  hands.add(arbor, hourHand, minuteHand);
  hands.position.set(DIAL.x, DIAL.y, DIAL.z + 0.01);

  // Motion work behind the dial: minute pinion drives the idler, whose pinion drives the hour wheel.
  const motionWork = new Group();
  const spec = MOTION_WORK;
  const pinion = new Gear(spec.minutePinion, brass, { thickness: GEAR_THICKNESS, bore: 0.012 });
  const idler = new Gear(spec.idler, brass, { thickness: GEAR_THICKNESS, bore: 0.012 });
  const idlerPinion = new Gear(spec.idlerPinion, brass, { thickness: GEAR_THICKNESS, bore: 0.01 });
  const hourWheel = new Gear(spec.hourWheel, brass, { thickness: GEAR_THICKNESS, bore: 0.014 });
  const reach = centerDistance(spec.minutePinion, spec.idler);
  const idlerX = reach * Math.cos(MESH_AXIS);
  const idlerY = reach * Math.sin(MESH_AXIS);
  pinion.mesh.position.set(0, 0, 0.0);
  hourWheel.mesh.position.set(0, 0, 0.026);
  idler.mesh.position.set(idlerX, idlerY, 0);
  idlerPinion.mesh.position.set(idlerX, idlerY, 0.026);
  const idlerArbor = createShaft(0.05, 0.007, steel);
  idlerArbor.position.set(idlerX, idlerY, 0.013);
  motionWork.add(pinion.mesh, idler.mesh, idlerPinion.mesh, hourWheel.mesh, idlerArbor);
  motionWork.position.set(DIAL.x, DIAL.y, DIAL.z - 0.1);
  const pinionStart = pinion.angle;
  const hourStart = meshedAngle(spec.idlerPinion.teeth, spec.hourWheel.teeth, meshedAngle(spec.minutePinion.teeth, spec.idler.teeth, pinionStart, MESH_AXIS), MESH_AXIS + Math.PI);

  // Count wheel with its locking lever.
  const countWheel = new Group();
  const countMesh = solid(new Mesh(countWheelGeometry(), brass));
  countWheel.add(countMesh);
  countWheel.position.set(COUNT.x, COUNT.y, COUNT.z);
  const countArbor = solid(createShaft(0.12, 0.012, steel));
  countArbor.position.set(COUNT.x, COUNT.y, COUNT.z);

  const lockingLever = new Group();
  const leverArm = solid(new Mesh(new BoxGeometry(LEVER_LENGTH, 0.016, 0.02), steel));
  leverArm.position.x = -LEVER_LENGTH / 2;
  const hook = solid(new Mesh(new BoxGeometry(0.02, 0.045, 0.02), steel));
  hook.position.set(-LEVER_LENGTH, -0.028, 0);
  lockingLever.add(leverArm, hook);
  lockingLever.position.copy(LEVER_PIVOT);
  const leverPost = solid(createShaft(0.06, 0.012, steel));
  leverPost.position.copy(LEVER_PIVOT);

  // Strike train: pin wheel with its pins, fly and the hammer.
  const pinWheel = new Group();
  const pinDisc = solid(new Mesh(new CylinderGeometry(PIN_WHEEL.radius, PIN_WHEEL.radius, 0.014, 40), brass));
  pinDisc.rotation.x = HALF_PI;
  pinWheel.add(pinDisc);
  const pinGeometry = new CylinderGeometry(0.008, 0.008, 0.05, 10);
  for (let i = 0; i < PIN_COUNT; i++) {
    const a = (i / PIN_COUNT) * 2 * Math.PI;
    const pin = solid(new Mesh(pinGeometry, steel));
    pin.rotation.x = HALF_PI;
    pin.position.set((PIN_WHEEL.radius - 0.012) * Math.cos(a), (PIN_WHEEL.radius - 0.012) * Math.sin(a), 0.03);
    pinWheel.add(pin);
  }
  pinWheel.position.set(PIN_WHEEL.x, PIN_WHEEL.y, PIN_WHEEL.z);

  const fly = new Group();
  const vane = solid(new Mesh(new BoxGeometry(0.26, 0.05, 0.004), steel));
  const vaneCross = solid(new Mesh(new BoxGeometry(0.05, 0.26, 0.004), steel));
  const flyHub = solid(createShaft(0.06, 0.012, steel));
  fly.add(vane, vaneCross, flyHub);
  fly.position.set(FLY.x, FLY.y, FLY.z);

  const bell = solid(
    new Mesh(
      new LatheGeometry(
        [
          new Vector2(BELL.radius, 0),
          new Vector2(BELL.radius - 0.01, 0.04),
          new Vector2(BELL.radius - 0.06, 0.1),
          new Vector2(0.09, 0.17),
          new Vector2(0.05, 0.21),
          new Vector2(0.0, 0.22),
        ],
        32,
      ),
      brass,
    ),
  );
  bell.position.set(BELL.x, BELL.y, 0);
  const bellStrap = solid(new Mesh(new BoxGeometry(0.34, 0.012, 0.03), steel));
  bellStrap.position.set(BELL.x, BELL.y + 0.23, 0);

  const hammer = new Group();
  const hammerArm = solid(new Mesh(new BoxGeometry(HAMMER_LENGTH, 0.012, 0.012), steel));
  hammerArm.position.x = -HAMMER_LENGTH / 2;
  const hammerHead = solid(new Mesh(new SphereGeometry(0.022, 14, 10), steel));
  hammerHead.position.x = -HAMMER_LENGTH;
  hammer.add(hammerArm, hammerHead);
  hammer.position.copy(HAMMER_PIVOT);
  const hammerPost = solid(new Mesh(new CylinderGeometry(0.012, 0.012, HAMMER_PIVOT.y - 1.13, 10), steel));
  hammerPost.position.set(HAMMER_PIVOT.x, (HAMMER_PIVOT.y + 1.13) / 2, 0);

  // A glass cover over the strike train, taken away by the cutaway together with the dial.
  const glassCover = new Mesh(new BoxGeometry(0.9, 1.0, 0.01), glass);
  glassCover.position.set(0.43, 0.6, 0.3);

  root.add(frame, dial, hands, motionWork, countWheel, countArbor, lockingLever, leverPost, pinWheel, fly, bell, bellStrap, hammer, hammerPost, glassCover);
  ctx.part("frame", frame);
  ctx.part("dial", dial);
  ctx.part("hands", hands);
  ctx.part("motionWork", motionWork);
  ctx.part("countWheel", countWheel);
  ctx.part("lockingLever", lockingLever);
  ctx.part("pinWheel", pinWheel);
  ctx.part("fly", fly);
  ctx.part("hammer", hammer);
  ctx.part("bell", bell);
  ctx.part("glassCover", glassCover);

  let blows = model.blows;
  let leverEvents = model.leverEvents;
  let ticks = model.ticks;

  function sync(): void {
    // The minute pinion turns clockwise as seen from the front; the other gears follow by meshing.
    const pinionAngle = pinionStart - model.minuteAngle;
    const idlerAngle = meshedAngle(spec.minutePinion.teeth, spec.idler.teeth, pinionAngle, MESH_AXIS);
    const hourAngle = meshedAngle(spec.idlerPinion.teeth, spec.hourWheel.teeth, idlerAngle, MESH_AXIS + Math.PI);
    pinion.setAngle(pinionAngle);
    idler.setAngle(idlerAngle);
    idlerPinion.setAngle(idlerAngle);
    hourWheel.setAngle(hourAngle);
    minuteHand.rotation.z = pinionAngle - pinionStart;
    hourHand.rotation.z = hourAngle - hourStart;

    countWheel.rotation.z = HALF_PI - (2 * Math.PI * model.countPosition) / COUNT_STEPS;
    lockingLever.rotation.z = -LEVER_ARC * model.leverLift;
    pinWheel.rotation.z = -model.pinWheelAngle;
    fly.rotation.z = -model.flyAngle;
    hammer.rotation.z = -HAMMER_LIFT * model.blowProgress;

    if (model.blows !== blows) {
      blows = model.blows;
      ctx.audio.impulse(bell, { preset: "bell", pitch: 1, gain: 0.9 });
    }
    if (model.leverEvents !== leverEvents) {
      leverEvents = model.leverEvents;
      ctx.audio.impulse(lockingLever, { preset: "clank", pitch: 1.2, gain: 0.5 });
    }
    if (model.ticks !== ticks) {
      ticks = model.ticks;
      ctx.audio.impulse(dial, { preset: "tick", gain: 0.35 });
    }
  }

  sync();
  return {
    root,
    sync,
    setCutaway(on) {
      dial.visible = !on;
      glassCover.visible = !on;
    },
  };
}
