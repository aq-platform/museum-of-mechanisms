import { BoxGeometry, CylinderGeometry, Group, Mesh, RingGeometry, TorusGeometry } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { Gear, gearDimensions } from "../../lib/parts";
import type { GearSpec } from "../../lib/parts";
import { MODULE, PLANETS, PLANET_TEETH, planetAngle, planetAxis, RING_TEETH, SUN_TEETH } from "./model";
import type { Member, PlanetaryModel } from "./model";

const AXIS_HEIGHT = 1;
const FACE = MODULE * 7;
const TAU = 2 * Math.PI;
const SUN: GearSpec = { teeth: SUN_TEETH, module: MODULE };
const PLANET: GearSpec = { teeth: PLANET_TEETH, module: MODULE };
const RING: GearSpec = { teeth: RING_TEETH, module: MODULE, internal: true };

const cylinderZ = (radius: number, length: number, material: Mesh["material"], z: number): Mesh => {
  const mesh = new Mesh(new CylinderGeometry(radius, radius, length, 20), material);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.z = z;
  return mesh;
};

export function createView(ctx: ViewContext, model: PlanetaryModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();
  const sunDims = gearDimensions(SUN);
  const planetDims = gearDimensions(PLANET);
  const ringDims = gearDimensions(RING);
  const orbit = sunDims.pitchRadius + planetDims.pitchRadius;
  const ringOuter = ringDims.rootRadius + MODULE * 3;

  const base = new Mesh(new BoxGeometry(1.3, 0.1, 0.8), materials.get("wood"));
  base.position.set(0, 0.05, 0);
  const backplate = new Mesh(new BoxGeometry(1.2, 1.5, 0.04), materials.get("wood"));
  backplate.position.set(0, 0.85, -0.36);

  const machine = new Group();
  machine.position.y = AXIS_HEIGHT;

  const sun = new Gear(SUN, materials.get("brass"), { thickness: FACE });
  sun.mesh.add(cylinderZ(0.025, 0.2, materials.get("steel"), 0.1));
  const sunMark = new Mesh(new BoxGeometry(0.02, 0.05, 0.012), materials.get("steel"));
  sunMark.position.set(sunDims.pitchRadius * 0.7, 0, FACE / 2 + 0.003);
  sun.mesh.add(sunMark);

  const ring = new Gear(RING, materials.get("steel"), { thickness: FACE });
  for (let k = 0; k < 6; k++) {
    const mark = new Mesh(new BoxGeometry(0.01, 0.036, FACE + 0.01), materials.get("brass"));
    const a = (TAU * k) / 6;
    mark.position.set((ringOuter + 0.002) * Math.cos(a), (ringOuter + 0.002) * Math.sin(a), 0);
    mark.rotation.z = a;
    ring.mesh.add(mark);
  }

  const planets: Gear[] = [];
  const planetGroup = new Group();
  for (let k = 0; k < PLANETS; k++) {
    const planet = new Gear(PLANET, materials.get("steel"), { thickness: FACE });
    planets.push(planet);
    planetGroup.add(planet.mesh);
  }

  const carrier = new Group();
  const hub = new Mesh(new CylinderGeometry(0.045, 0.045, 0.024, 24), materials.get("brass"));
  hub.rotation.x = Math.PI / 2;
  hub.position.z = -0.075;
  const hubShaft = cylinderZ(0.03, 0.26, materials.get("brass"), -0.19);
  carrier.add(hub, hubShaft);
  for (let k = 0; k < PLANETS; k++) {
    const a = (TAU * k) / PLANETS;
    const arm = new Mesh(new BoxGeometry(orbit, 0.05, 0.02), materials.get("brass"));
    arm.position.set((orbit / 2) * Math.cos(a), (orbit / 2) * Math.sin(a), -0.075);
    arm.rotation.z = a;
    const pin = cylinderZ(0.012, 0.16, materials.get("steel"), -0.005);
    pin.position.x = orbit * Math.cos(a);
    pin.position.y = orbit * Math.sin(a);
    carrier.add(arm, pin);
  }

  const rollers = new Group();
  rollers.position.y = AXIS_HEIGHT;
  for (const deg of [248, 292]) {
    const a = (deg * Math.PI) / 180;
    const roller = cylinderZ(0.03, 0.3, materials.get("steel"), -0.17);
    roller.position.x = (ringOuter + 0.03) * Math.cos(a);
    roller.position.y = (ringOuter + 0.03) * Math.sin(a);
    rollers.add(roller);
  }

  const frame = new Group();
  frame.add(base, backplate, rollers);

  const brake = new Mesh(new BoxGeometry(0.06, 0.03, 0.06), materials.get("brass"));
  const shoeAt: Record<Member, { x: number; y: number; z: number }> = {
    sun: { x: 0, y: 0.04, z: 0.12 },
    ring: { x: 0, y: ringOuter + 0.022, z: 0 },
    carrier: { x: 0, y: 0.045, z: -0.2 },
  };
  brake.position.set(shoeAt[model.locked].x, shoeAt[model.locked].y, shoeAt[model.locked].z);

  const casing = new Mesh(new RingGeometry(ringDims.tipRadius - 0.004, ringOuter + 0.006, 72), materials.get("glass"));
  casing.position.z = FACE / 2 + 0.012;

  // Pitch circles are the circles that roll on each other without slipping; they show only in the cutaway.
  const pitchCircles = new Group();
  const circle = (radius: number): Mesh => {
    const mesh = new Mesh(new TorusGeometry(radius, 0.003, 6, 96), materials.get("brass"));
    mesh.position.z = FACE / 2 + 0.004;
    return mesh;
  };
  const sunCircle = circle(sunDims.pitchRadius);
  const ringCircle = circle(ringDims.pitchRadius);
  const planetCircles = planets.map(() => circle(planetDims.pitchRadius));
  pitchCircles.add(sunCircle, ringCircle, ...planetCircles);
  pitchCircles.visible = false;

  machine.add(sun.mesh, ring.mesh, planetGroup, carrier, brake, casing, pitchCircles);
  root.add(frame, machine);

  ctx.part("sunGear", sun.mesh);
  ctx.part("planetGears", planetGroup);
  ctx.part("ringGear", ring.mesh);
  ctx.part("carrier", carrier);
  ctx.part("brake", brake);
  ctx.part("frame", frame);
  ctx.part("casing", casing);
  ctx.part("pitchCircles", pitchCircles);

  const whir = ctx.audio.loop(carrier, { preset: "whir", rate: 0, gain: 0 });
  const sunPitch = TAU / SUN_TEETH;
  let lastTooth = Math.floor((model.angles.sun - model.angles.carrier) / sunPitch);
  let lastLocked = model.locked;

  const sync = (): void => {
    const { sun: s, ring: r, carrier: c } = model.angles;
    sun.setAngle(s);
    ring.setAngle(r);
    carrier.rotation.z = c;
    for (let k = 0; k < PLANETS; k++) {
      const axis = planetAxis(c, k);
      const planet = planets[k] as Gear;
      planet.mesh.position.set(orbit * Math.cos(axis), orbit * Math.sin(axis), 0);
      planet.setAngle(planetAngle(s, c, k));
      (planetCircles[k] as Mesh).position.set(orbit * Math.cos(axis), orbit * Math.sin(axis), FACE / 2 + 0.004);
    }
    const target = shoeAt[model.locked];
    brake.position.x += (target.x - brake.position.x) * 0.25;
    brake.position.y += (target.y - brake.position.y) * 0.25;
    brake.position.z += (target.z - brake.position.z) * 0.25;

    const tooth = Math.floor((s - c) / sunPitch);
    if (tooth !== lastTooth) {
      lastTooth = tooth;
      ctx.audio.impulse(sun.mesh, { preset: "tick", pitch: 0.8 + 0.4 * Math.min(1, model.inputSpeed / 12), gain: 0.35 });
    }
    if (model.locked !== lastLocked) {
      lastLocked = model.locked;
      if (ctx.state.playing) ctx.audio.impulse(brake, { preset: "clank", pitch: 1, gain: 0.5 });
    }
    whir.update({ rate: ctx.state.playing ? (model.inputSpeed * model.engage) / 8 : 0, gain: ctx.state.playing ? 0.1 * model.engage : 0 });
  };
  sync();

  return {
    root,
    sync,
    setCutaway(on) {
      casing.visible = !on;
      pitchCircles.visible = on;
    },
  };
}
