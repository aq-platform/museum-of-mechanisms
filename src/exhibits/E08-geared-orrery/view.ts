import { BoxGeometry, CylinderGeometry, Group, Mesh, SphereGeometry, TorusGeometry } from "three";
import type { Material, Object3D } from "three";
import { Gear, meshedAngle } from "../../lib/parts";
import type { ExhibitView, ViewContext } from "../types";
import {
  BASE_TOP,
  CASE_RADIUS,
  CASE_TOP,
  EARTH_ARM_HEIGHT,
  EARTH_BEAD,
  EARTH_ORBIT,
  GEAR_THICKNESS,
  PLACES,
  SHAFT_RADIUS,
  SHAFT_TOP,
  SUN_HEIGHT,
  counterPosition,
} from "./geometry";
import type { Place } from "./geometry";
import type { OrreryModel } from "./model";
import { MODULE } from "./train";

/** Ticks of the drive wheel per turn of Earth's shaft. */
const WHEEL_TEETH = 24;
const WHEEL_MODULE = 0.007;
const WHEEL_HEIGHT = 0.13;

function cylinder(radius: number, from: number, to: number, material: Material, segments = 16): Mesh {
  const mesh = new Mesh(new CylinderGeometry(radius, radius, to - from, segments), material);
  mesh.position.y = (from + to) / 2;
  return mesh;
}

/** A gear lying flat, turning about the vertical axis. Its outline frame has x along the hall and y along minus z. */
function addGear(parent: Object3D, teeth: number, module: number, thickness: number, x: number, y: number, z: number, material: Material): Gear {
  const gear = new Gear({ teeth, module }, material, { thickness });
  const holder = new Group();
  holder.rotation.x = -Math.PI / 2;
  holder.position.set(x, y, z);
  holder.add(gear.mesh);
  parent.add(holder);
  return gear;
}

interface Stage {
  readonly place: Place;
  readonly a: Gear;
  readonly b: Gear;
  readonly c: Gear;
  readonly e: Gear;
  /** Where the counter gears stand when the model's angles are zero, so the teeth interlock. */
  readonly counterPhase: number;
  readonly tubePhase: number;
}

export function createView(ctx: ViewContext, model: OrreryModel): ExhibitView {
  const { materials } = ctx;
  const brass = materials.get("brass");
  const steel = materials.get("steel");
  const wood = materials.get("wood");
  const glass = materials.get("glass");
  const root = new Group();

  // Base: two stepped wooden discs.
  const base = new Group();
  base.add(cylinder(0.75, 0, 0.08, wood, 48), cylinder(0.52, 0.08, BASE_TOP, wood, 48));
  root.add(base);

  // Earth's main shaft, with a toothed drive wheel at the bottom and a drive gear for each planet.
  const mainShaft = new Group();
  mainShaft.add(cylinder(SHAFT_RADIUS, BASE_TOP, SHAFT_TOP, steel, 12));
  const wheel = addGear(mainShaft, WHEEL_TEETH, WHEEL_MODULE, 0.012, 0, WHEEL_HEIGHT, 0, steel);

  const counterShafts = new Group();
  const planetGears = new Group();
  const stages: Stage[] = PLACES.map((place) => {
    const { train } = place;
    const at = counterPosition(place);
    // The local (x, y) of a gear becomes world (x, -z), so the direction `axis` points to world (cos, -sin).
    const worldX = at.x;
    const worldZ = -at.y;
    const a = addGear(mainShaft, train.a, MODULE, GEAR_THICKNESS, 0, place.stageOne, 0, brass);
    const b = addGear(counterShafts, train.b, MODULE, GEAR_THICKNESS, worldX, place.stageOne, worldZ, brass);
    const c = addGear(counterShafts, train.c, MODULE, GEAR_THICKNESS, worldX, place.stageTwo, worldZ, steel);
    const pin = cylinder(SHAFT_RADIUS, BASE_TOP, place.stageTwo + GEAR_THICKNESS, steel, 8);
    pin.position.x = worldX;
    pin.position.z = worldZ;
    counterShafts.add(pin);
    const e = addGear(planetGears, train.e, MODULE, GEAR_THICKNESS, 0, place.stageTwo, 0, brass);
    const tube = cylinder(place.tubeRadius, place.stageTwo, place.armHeight, steel, 14);
    planetGears.add(tube);
    // b meshes a on the counter shaft's side; c is rigid with b and meshes e, which lies on the opposite side of c.
    const counterPhase = meshedAngle(train.a, train.b, 0, place.axis);
    const tubePhase = meshedAngle(train.c, train.e, counterPhase, place.axis + Math.PI);
    return { place, a, b, c, e, counterPhase, tubePhase };
  });
  root.add(mainShaft, counterShafts, planetGears);

  // The glass case around the gear train. The cutaway takes it away.
  const caseGlass = new Mesh(new CylinderGeometry(CASE_RADIUS, CASE_RADIUS, CASE_TOP - BASE_TOP, 48, 1, true), glass);
  caseGlass.position.y = (CASE_TOP + BASE_TOP) / 2;
  const caseGroup = new Group();
  caseGroup.add(caseGlass);
  root.add(caseGroup);

  // Arms: a thin bar from the centre to a bead, turning about the vertical axis. The orbit ring appears in the cutaway.
  interface Arm {
    readonly group: Group;
    readonly part: Group;
    readonly ring: Mesh;
    readonly bead: Mesh;
  }
  const makeArm = (orbit: number, bead: number, height: number, material: Material, saturn = false): Arm => {
    const part = new Group();
    const group = new Group();
    group.position.y = height;
    const bar = new Mesh(new BoxGeometry(orbit, 0.012, 0.012), steel);
    bar.position.x = orbit / 2;
    const ball = new Mesh(new SphereGeometry(bead, 24, 16), material);
    ball.position.x = orbit;
    group.add(bar, ball);
    if (saturn) {
      const ringMesh = new Mesh(new TorusGeometry(bead * 1.7, 0.006, 8, 40), steel);
      ringMesh.position.x = orbit;
      ringMesh.rotation.x = Math.PI / 2 - 0.4;
      group.add(ringMesh);
    }
    const ring = new Mesh(new TorusGeometry(orbit, 0.003, 6, 96), steel);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = height;
    ring.visible = false;
    part.add(group, ring);
    root.add(part);
    return { group, part, ring, bead: ball };
  };
  const planetMaterial = { mercury: steel, venus: brass, mars: steel, jupiter: brass, saturn: brass } as const;
  const arms = stages.map((s) => makeArm(s.place.orbit, s.place.bead, s.place.armHeight, planetMaterial[s.place.train.id], s.place.train.id === "saturn"));
  const earth = makeArm(EARTH_ORBIT, EARTH_BEAD, EARTH_ARM_HEIGHT, wood);

  // The sun sits on the top of the main shaft.
  const sun = new Group();
  const sunBall = new Mesh(new SphereGeometry(0.08, 28, 18), brass);
  sunBall.position.y = SUN_HEIGHT;
  sun.add(sunBall);
  root.add(sun);

  ctx.part("base", base);
  ctx.part("mainShaft", mainShaft);
  ctx.part("counterShafts", counterShafts);
  ctx.part("planetTubes", planetGears);
  ctx.part("case", caseGroup);
  ctx.part("sun", sun);
  ctx.part("earth", earth.part);
  stages.forEach((s, i) => ctx.part(s.place.train.id, (arms[i] as Arm).part));

  const rings = [...arms, earth].map((a) => a.ring);
  const ticks = (): number => Math.floor((model.earthTravel * WHEEL_TEETH) / (2 * Math.PI));
  const turns = (): number => Math.floor(model.earthTravel / (2 * Math.PI));
  const mercuryTurns = (): number => Math.floor((model.tubeTravel[0] ?? 0) / (2 * Math.PI));
  let lastTicks = ticks();
  let lastTurns = turns();
  let lastMercury = mercuryTurns();

  return {
    root,
    sync() {
      const earthAngle = model.earthAngle;
      wheel.setAngle(earthAngle);
      earth.group.rotation.y = earthAngle;
      stages.forEach((s, i) => {
        const counter = s.counterPhase + (model.counterAngles[i] ?? 0);
        s.a.setAngle(earthAngle);
        s.b.setAngle(counter);
        s.c.setAngle(counter);
        const tube = model.tubeAngles[i] ?? 0;
        s.e.setAngle(s.tubePhase + tube);
        (arms[i] as Arm).group.rotation.y = tube;
      });

      // A tooth of the drive wheel is a tick, a turn of Earth a chime and a turn of Mercury a bell: each follows the model.
      const now = { ticks: ticks(), turns: turns(), mercury: mercuryTurns() };
      if (ctx.state.playing) {
        if (now.ticks !== lastTicks) ctx.audio.impulse(wheel.mesh, { preset: "tick", pitch: now.ticks % 2 === 0 ? 0.9 : 1.1, gain: 0.5 });
        if (now.turns !== lastTurns) ctx.audio.impulse(earth.bead, { preset: "chime", gain: 0.7 });
        if (now.mercury !== lastMercury) ctx.audio.impulse((arms[0] as Arm).bead, { preset: "bell", pitch: 1.3, gain: 0.6 });
      }
      lastTicks = now.ticks;
      lastTurns = now.turns;
      lastMercury = now.mercury;
    },
    setCutaway(on) {
      caseGlass.visible = !on;
      for (const ring of rings) ring.visible = on;
    },
  };
}
