import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, SphereGeometry } from "three";
import type { Material, Object3D } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { CRANK, LAP_AND_LEAD, LINK_THROW, ROD, WHEEL_RADIUS } from "./model";
import type { SideState, ValveGearModel } from "./model";

/** Driving axle height and the two driving axles' places along the locomotive (z, forward is +z), m. */
const AXLE_Y = 0.56;
const AXLES = [0, -1] as const;
/** Planes across the locomotive (x, m): wheels, main rod and cylinder, coupling rod, and the valve gear outside them. */
const X_WHEEL = 0.7;
const X_MAIN = 0.82;
const X_COUPLING = 0.88;
const X_GEAR = 0.93;
/** The piston sits this far ahead of the crosshead on its rod. */
const PISTON_REACH = 0.55;
/** Where the valve rod pivots on the combination lever, and the lever's length. */
const VALVE_Y = 1.15;
const LEVER_LENGTH = 0.5;
/** The expansion link: trunnion place, return crank radius and the link's lower arm (eccentric rod end). */
const LINK = { y: 0.98, z: 0.6, returnCrank: 0.12, arm: 0.35 };
/** The combination lever's radius rod pivot lies this fraction of the way down from its top. */
const LEVER_SPLIT = LAP_AND_LEAD / (CRANK + LAP_AND_LEAD);
/** Block distance from the trunnion at full gear, so the block's swing is the radius rod's throw. */
const BLOCK_REACH = ((1 - LEVER_SPLIT) * LINK_THROW * LINK.arm) / LINK.returnCrank;
/** Mid-position of the valve and the crosshead along z. */
const CYLINDER_Z = ROD + PISTON_REACH;
const CYLINDER_LENGTH = 0.55;
const CHEST_LENGTH = 0.4;
const SLEEPERS = 12;
const TYRE_BLOCKS = 24;
const TRACK_HALF = 3.1;
const REVERSER_Z = -2;
const REVERSER_Y = 0.93;
const SHAFT = { y: 0.8, z: LINK.z };
const LEVER_ARM = 0.13;
const LEVER_SWING = 0.55;

const unit = new BoxGeometry(1, 1, 1);

function block(material: Material, w: number, h: number, d: number, x = 0, y = 0, z = 0): Mesh {
  const mesh = new Mesh(unit, material);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  return mesh;
}

/** A cylinder of `radius` and `length` whose axis runs along `axis`. */
function cylinder(material: Material, radius: number, length: number, axis: "x" | "y" | "z", x = 0, y = 0, z = 0, segments = 16): Mesh {
  const mesh = new Mesh(new CylinderGeometry(radius, radius, length, segments), material);
  if (axis === "x") mesh.rotation.z = Math.PI / 2;
  if (axis === "z") mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  return mesh;
}

/** Lays a unit box of thickness `w` (x) and width `d` between two points of the y-z plane at x. */
function span(mesh: Object3D, x: number, y1: number, z1: number, y2: number, z2: number, w: number, d: number): void {
  const dy = y2 - y1;
  const dz = z2 - z1;
  mesh.position.set(x, (y1 + y2) / 2, (z1 + z2) / 2);
  mesh.rotation.set(Math.atan2(dz, dy), 0, 0);
  mesh.scale.set(w, Math.hypot(dy, dz), d);
}

interface SideView {
  readonly group: Group;
  readonly parts: Readonly<Record<string, readonly Object3D[]>>;
  update(s: SideState, lever: number): void;
  setCutaway(on: boolean): void;
}

/** One side of the locomotive in a frame whose +x points outward; the other side is this one mirrored. */
function buildSide(materials: ViewContext["materials"]): SideView {
  const brass = materials.get("brass");
  const steel = materials.get("steel");
  const glass = materials.get("glass");
  const group = new Group();

  // Driving wheels: rim, spokes, hub, counterweight, and the crank pin all turn together.
  const wheels: Group[] = AXLES.map((z) => {
    const wheel = new Group();
    wheel.position.set(X_WHEEL, AXLE_Y, z);
    wheel.add(cylinder(brass, 0.07, 0.1, "x"), block(brass, 0.05, 0.2, 0.1, 0, 0, -0.3));
    // The tyre is a ring of short blocks, which keeps the wheel's bounding box round as it turns.
    for (let i = 0; i < TYRE_BLOCKS; i++) {
      const segment = new Group();
      segment.rotation.x = (i * 2 * Math.PI) / TYRE_BLOCKS;
      segment.add(block(steel, 0.07, 0.07, ((2 * Math.PI * WHEEL_RADIUS) / TYRE_BLOCKS) * 1.04, 0, WHEEL_RADIUS - 0.035, 0));
      wheel.add(segment);
    }
    for (let i = 0; i < 8; i++) {
      const spoke = new Group();
      spoke.rotation.x = (i * Math.PI) / 4;
      spoke.add(block(steel, 0.04, WHEEL_RADIUS - 0.08, 0.04, 0, (WHEEL_RADIUS - 0.08) / 2 + 0.03, 0));
      wheel.add(spoke);
    }
    wheel.add(cylinder(steel, 0.022, 0.18, "x", 0.12, 0, CRANK));
    return wheel;
  });
  group.add(...wheels);

  // The rods between the wheels and the cylinder.
  // Each rod is a group so that the exploded view can move it while its bar is laid between the pins every frame.
  const mainRod = new Group();
  const mainBar = block(steel, 0.03, 1, 0.05);
  mainRod.add(mainBar);
  const couplingRod = new Group();
  const couplingBar = block(steel, 0.03, 1, 0.05);
  couplingRod.add(couplingBar);
  group.add(mainRod, couplingRod);

  // Crosshead with its slide bars, piston rod and piston.
  const crosshead = new Group();
  crosshead.position.set(X_MAIN, AXLE_Y, 0);
  const slide = new Group();
  slide.add(block(steel, 0.12, 0.1, 0.12), block(steel, 0.11, 0.03, 0.04, X_GEAR - X_MAIN - 0.055, 0.06, 0));
  const pistonRod = cylinder(steel, 0.02, PISTON_REACH, "z", 0, 0, PISTON_REACH / 2);
  const piston = cylinder(steel, 0.088, 0.08, "z", 0, 0, PISTON_REACH);
  slide.add(pistonRod, piston);
  crosshead.add(slide);
  for (const side of [1, -1]) crosshead.add(block(steel, 0.04, 0.025, 0.6, 0, 0.09 * side, 1.5));
  group.add(crosshead);

  // Cylinder and steam chest: solid casings that the cutaway swaps for glass.
  const cylinderPart = new Group();
  cylinderPart.position.set(X_MAIN, AXLE_Y, 0);
  const cylinderCasing = cylinder(brass, 0.1, CYLINDER_LENGTH, "z", 0, 0, CYLINDER_Z, 24);
  const cylinderGlass = cylinder(glass, 0.1, CYLINDER_LENGTH, "z", 0, 0, CYLINDER_Z, 24);
  cylinderGlass.visible = false;
  cylinderPart.add(
    cylinderCasing,
    cylinderGlass,
    cylinder(brass, 0.108, 0.03, "z", 0, 0, CYLINDER_Z - CYLINDER_LENGTH / 2),
    cylinder(brass, 0.108, 0.03, "z", 0, 0, CYLINDER_Z + CYLINDER_LENGTH / 2),
    cylinder(brass, 0.025, VALVE_Y - AXLE_Y - 0.14, "y", X_GEAR - X_MAIN - 0.055, (VALVE_Y - AXLE_Y) / 2 - 0.02, CYLINDER_Z),
  );
  group.add(cylinderPart);

  const chestPart = new Group();
  chestPart.position.set(X_GEAR, VALVE_Y, 0);
  const chestCasing = cylinder(brass, 0.05, CHEST_LENGTH, "z", 0, 0, CYLINDER_Z, 20);
  const chestGlass = cylinder(glass, 0.05, CHEST_LENGTH, "z", 0, 0, CYLINDER_Z, 20);
  chestGlass.visible = false;
  chestPart.add(chestCasing, chestGlass, cylinder(brass, 0.056, 0.025, "z", 0, 0, CYLINDER_Z - CHEST_LENGTH / 2), cylinder(brass, 0.056, 0.025, "z", 0, 0, CYLINDER_Z + CHEST_LENGTH / 2));
  group.add(chestPart);

  // Valve rod with its two piston-valve heads, inside the chest.
  const valveRod = new Group();
  valveRod.position.set(X_GEAR, VALVE_Y, 0);
  const valve = new Group();
  valveRod.add(valve);
  valve.add(
    block(steel, 0.02, 0.02, CYLINDER_Z - ROD + 0.07, 0, 0, (ROD + CYLINDER_Z + 0.07) / 2),
    cylinder(steel, 0.035, 0.09, "z", 0, 0, CYLINDER_Z - 0.07),
    cylinder(steel, 0.035, 0.09, "z", 0, 0, CYLINDER_Z + 0.07),
    cylinder(steel, 0.02, 0.05, "x", 0, 0, ROD),
  );
  group.add(valveRod);

  // Combination lever with its union link, and the radius rod.
  const combinationLever = new Group();
  const leverBar = block(brass, 0.022, 1, 0.04);
  const unionLink = block(steel, 0.022, 1, 0.025);
  combinationLever.add(leverBar, unionLink);
  const radiusRod = new Group();
  const radiusBar = block(steel, 0.02, 1, 0.035);
  radiusRod.add(radiusBar);
  group.add(combinationLever, radiusRod);

  // Expansion link, swung by the return crank; the block rides in it.
  const expansionLink = new Group();
  const link = new Group();
  link.position.set(X_GEAR, LINK.y, LINK.z);
  const linkBlock = block(brass, 0.045, 0.06, 0.05, 0.02, 0, 0);
  link.add(block(steel, 0.025, 0.46, 0.03), block(steel, 0.02, LINK.arm, 0.03, 0, -LINK.arm / 2, 0), linkBlock);
  expansionLink.add(link, cylinder(steel, 0.03, 0.06, "x", X_GEAR, LINK.y, LINK.z));
  group.add(expansionLink);

  // Return crank on the driving axle and the eccentric rod to the link's lower arm.
  const eccentricRod = new Group();
  const returnCrank = new Group();
  returnCrank.position.set(X_GEAR - 0.005, AXLE_Y, 0);
  returnCrank.add(cylinder(steel, 0.05, 0.03, "x"), block(steel, 0.025, LINK.returnCrank, 0.035, 0, LINK.returnCrank / 2, 0), cylinder(brass, 0.025, 0.04, "x", 0.01, LINK.returnCrank, 0));
  const eccentricBar = block(steel, 0.02, 1, 0.035);
  eccentricRod.add(returnCrank, eccentricBar);
  group.add(eccentricRod);

  const g = LEVER_SPLIT;
  return {
    group,
    parts: {
      drivingWheels: wheels,
      mainRod: [mainRod],
      couplingRod: [couplingRod],
      crosshead: [crosshead],
      cylinder: [cylinderPart],
      steamChest: [chestPart],
      valveRod: [valveRod],
      combinationLever: [combinationLever],
      radiusRod: [radiusRod],
      expansionLink: [expansionLink],
      eccentricRod: [eccentricRod],
    },
    update(s, lever) {
      const sin = Math.sin(s.crank);
      const cos = Math.cos(s.crank);
      const q = ROD + s.crosshead;
      const pinY = AXLE_Y - CRANK * sin;
      const pinZ = CRANK * cos;
      // The wheels turn forward as the crank angle grows; each side's wheels follow its own crank.
      for (const wheel of wheels) wheel.rotation.x = s.crank;
      span(mainBar, X_MAIN, pinY, pinZ, AXLE_Y, q, 0.03, 0.05);
      const rearZ = (AXLES[1] ?? 0) + CRANK * cos;
      span(couplingBar, X_COUPLING, pinY, pinZ, pinY, rearZ, 0.03, 0.05);
      slide.position.z = q;

      // Valve gear. U is where the valve rod end stands, ahead of its mid-position.
      const u = -s.valve;
      const dz = s.crosshead - u;
      const reach = Math.sqrt(Math.max(1e-6, LEVER_LENGTH * LEVER_LENGTH - dz * dz));
      const topY = VALVE_Y;
      const topZ = ROD + u;
      const footY = VALVE_Y - reach;
      const footZ = ROD + s.crosshead;
      span(leverBar, X_GEAR, topY, topZ, footY, footZ, 0.022, 0.04);
      span(unionLink, X_GEAR, AXLE_Y + 0.065, footZ, footY, footZ, 0.022, 0.025);
      valve.position.z = u;

      const sinAlpha = -(LINK.returnCrank / LINK.arm) * sin;
      const alpha = Math.asin(sinAlpha);
      link.rotation.x = alpha;
      const reachY = lever * BLOCK_REACH;
      linkBlock.position.y = reachY;
      const blockY = LINK.y + reachY * Math.cos(alpha);
      const blockZ = LINK.z + reachY * sinAlpha;
      const pivotY = topY + g * (footY - topY);
      const pivotZ = topZ + g * (footZ - topZ);
      span(radiusBar, X_GEAR + 0.03, pivotY, pivotZ, blockY, blockZ, 0.02, 0.035);

      returnCrank.rotation.x = s.crank;
      span(
        eccentricBar,
        X_GEAR + 0.015,
        AXLE_Y + LINK.returnCrank * cos,
        LINK.returnCrank * sin,
        LINK.y - LINK.arm * Math.cos(alpha),
        LINK.z + LINK.returnCrank * sin,
        0.02,
        0.035,
      );
    },
    setCutaway(on) {
      cylinderCasing.visible = !on;
      cylinderGlass.visible = on;
      chestCasing.visible = !on;
      chestGlass.visible = on;
    },
  };
}

export function createView(ctx: ViewContext, model: ValveGearModel): ExhibitView {
  const { materials } = ctx;
  const brass = materials.get("brass");
  const steel = materials.get("steel");
  const wood = materials.get("wood");
  const root = new Group();

  // Track: rails fixed, sleepers slide back as the locomotive travels.
  const track = new Group();
  for (const side of [1, -1]) track.add(block(steel, 0.07, 0.06, 2 * TRACK_HALF + 0.1, 0.7 * side, 0.08, 0));
  const sleepers: Mesh[] = [];
  for (let i = 0; i < SLEEPERS; i++) {
    const sleeper = block(wood, 1.9, 0.05, 0.14, 0, 0.025, 0);
    sleepers.push(sleeper);
    track.add(sleeper);
  }
  root.add(track);

  // Boiler, frame and cab.
  const body = new Group();
  const barrel = cylinder(steel, 0.5, 3.85, "z", 0, 1.35, 0.225, 32);
  body.add(barrel, cylinder(brass, 0.52, 0.06, "z", 0, 1.35, 2.18, 32));
  for (const z of [-1.2, -0.2, 0.8, 1.7]) body.add(cylinder(brass, 0.512, 0.05, "z", 0, 1.35, z, 32));
  const chimney = cylinder(brass, 0.07, 0.4, "y", 0, 1.95, 1.9);
  const flare = new Mesh(new ConeGeometry(0.11, 0.1, 16), brass);
  flare.rotation.x = Math.PI;
  flare.position.set(0, 2.12, 1.9);
  const dome = new Mesh(new SphereGeometry(0.18, 18, 12), brass);
  dome.position.set(0, 1.85, 0.3);
  body.add(chimney, flare, dome);
  for (const side of [1, -1]) body.add(block(steel, 0.04, 0.3, 4.6, 0.55 * side, 0.7, 0.05));
  for (const z of AXLES) body.add(cylinder(steel, 0.04, 1.5, "x", 0, AXLE_Y, z));
  body.add(block(steel, 1.9, 0.25, 0.08, 0, 0.58, 2.42), block(steel, 1.9, 0.25, 0.08, 0, 0.58, -2.75));
  body.add(block(wood, 1.2, 0.04, 1.2, 0, 0.85, -2.15), block(wood, 1.3, 0.05, 1.3, 0, 2.1, -2.15));
  for (const x of [-0.55, 0.55]) for (const z of [-2.7, -1.6]) body.add(block(wood, 0.05, 1.2, 0.05, x, 1.47, z));
  root.add(body);

  // Reverser: the lever in the cab, the reach rod along the frame and the reversing shaft with its arm.
  const reverser = new Group();
  const lever = new Group();
  lever.position.set(0, REVERSER_Y, REVERSER_Z);
  lever.add(block(steel, 0.03, 0.6, 0.03, 0, 0.27, 0), block(steel, 0.025, LEVER_ARM, 0.025, 0, -LEVER_ARM / 2, 0), cylinder(brass, 0.03, 0.05, "x", 0, 0.58, 0));
  const shaftArm = new Group();
  shaftArm.position.set(0, SHAFT.y, SHAFT.z);
  shaftArm.add(block(steel, 0.025, LEVER_ARM, 0.025, 0, -LEVER_ARM / 2, 0), cylinder(steel, 0.025, 1.6, "x"));
  const reachRod = block(steel, 0.025, 0.02, 1, 0, 0, 0);
  reverser.add(lever, shaftArm, reachRod);
  for (let i = -3; i <= 3; i++) reverser.add(block(brass, 0.04, 0.025, 0.025, 0, REVERSER_Y + 0.55 * Math.cos(i * 0.18), REVERSER_Z + 0.55 * Math.sin(i * 0.18)));
  root.add(reverser);

  // Both sides: the right one as built, the left a mirror image a quarter turn behind.
  const sides = [buildSide(materials), buildSide(materials)] as const;
  sides[1].group.scale.x = -1;
  root.add(sides[0].group, sides[1].group);

  ctx.part("boiler", body);
  ctx.part("track", track);
  ctx.part("reverser", reverser);
  for (const side of sides) {
    for (const [id, objects] of Object.entries(side.parts)) for (const object of objects) ctx.part(id, object);
  }

  const rolling = ctx.audio.loop(barrel, { preset: "roll", rate: 1, gain: 0 });
  let lastBeat = model.exhaustBeats;
  const period = 2 * TRACK_HALF;

  return {
    root,
    sync() {
      model.sides.forEach((state, i) => sides[i]?.update(state, model.lever));
      const alpha = model.lever * LEVER_SWING;
      lever.rotation.x = alpha;
      shaftArm.rotation.x = alpha;
      const handleZ = REVERSER_Z - LEVER_ARM * Math.sin(alpha);
      const shaftZ = SHAFT.z - LEVER_ARM * Math.sin(alpha);
      const armY = REVERSER_Y - LEVER_ARM * Math.cos(alpha);
      span(reachRod, 0, armY, handleZ, SHAFT.y - LEVER_ARM * Math.cos(alpha), shaftZ, 0.025, 0.02);

      sleepers.forEach((sleeper, i) => {
        const ahead = (((((i + 0.5) * period) / SLEEPERS - model.travel) % period) + period) % period;
        sleeper.position.z = ahead - TRACK_HALF;
      });

      const beats = model.exhaustBeats;
      if (ctx.state.playing && beats > lastBeat) ctx.audio.impulse(chimney, { preset: "clank", pitch: 0.45 + 0.05 * Math.min(4, Math.abs(model.wheelSpeed)), gain: 0.6 });
      lastBeat = beats;
      rolling.update({ rate: 0.4 + Math.abs(model.wheelSpeed) / 6, gain: ctx.state.playing ? 0.18 : 0 });
    },
    setCutaway(on) {
      for (const side of sides) side.setCutaway(on);
    },
  };
}
