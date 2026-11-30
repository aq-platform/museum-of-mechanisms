import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SphereGeometry, TorusGeometry, Vector3 } from "three";
import type { Object3D } from "three";
import { createRod, LivePlot, placeRod } from "../../lib/parts";
import type { ExhibitView, ViewContext } from "../types";
import { CYLINDER_HEIGHT, DISPLACER_BASE, DISPLACER_LEAD, GEOMETRY, displacerHeight, pistonHeight } from "./model";
import type { StirlingModel } from "./model";

/** Scene metres per metre of the real engine. */
const S = 6;
const CX = -0.35;
const CRANK_Y = 0.4;
const CRANK_R = S * GEOMETRY.crankRadius;
/** Distance from the piston's crown down to its wrist pin, in scene metres. */
const PIN_DROP = S * 0.03;
/** Scene height of the lowest crown of the power piston. */
const Y0 = CRANK_Y + PIN_DROP + S * (GEOMETRY.rodLength - GEOMETRY.crankRadius);
const BORE = S * GEOMETRY.boreRadius;
const LUG_Z = 0.12;
const FLYWHEEL_Z = -0.4;
const PSI = 6894.757293168;
const CUBIC_INCH = 1.6387064e-5;
const PLOT_SIZE = { width: 512, height: 320 };

export function createView(ctx: ViewContext, model: StirlingModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();
  const unit = new CylinderGeometry(1, 1, 1, 32);
  const box = new BoxGeometry(1, 1, 1);
  const cylinder = (material: "brass" | "steel" | "wood" | "glass", radius: number, height: number): Mesh => {
    const mesh = new Mesh(unit, materials.get(material));
    mesh.scale.set(radius, height, radius);
    return mesh;
  };
  const block = (material: "brass" | "steel" | "wood", w: number, h: number, d: number): Mesh => {
    const mesh = new Mesh(box, materials.get(material));
    mesh.scale.set(w, h, d);
    return mesh;
  };
  /** A steel cylinder lying along z. */
  const pin = (radius: number, length: number): Mesh => {
    const mesh = cylinder("steel", radius, length);
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  };
  const put = <T extends Object3D>(object: T, x: number, y: number, z: number, parent: Object3D = root): T => {
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  };
  const rod = (): Mesh => createRod(new Vector3(), new Vector3(0, 1, 0), 0.015, materials.get("steel"));

  // Base, columns and arms that hold the cylinder.
  put(block("wood", 1.7, 0.06, 1), 0, 0.03, 0);
  const armY = Y0 - 0.06;
  for (const side of [-1, 1]) {
    put(block("steel", 0.04, armY - 0.06, 0.04), CX + side * 0.26, 0.06 + (armY - 0.06) / 2, 0);
    put(block("steel", 0.1, 0.04, 0.06), CX + side * 0.21, armY, 0);
  }

  // The cylinder: a glass wall, cooling fins around the cold end, the heated cap on top.
  const wallBottom = Y0 - 0.05;
  const capInside = Y0 + S * CYLINDER_HEIGHT;
  const casing = new Group();
  put(cylinder("glass", BORE * 1.1, capInside - wallBottom), CX, (capInside + wallBottom) / 2, 0, casing);
  root.add(casing);
  const fins = new Group();
  for (let k = 0; k < 6; k++) put(cylinder("steel", BORE * 1.55, 0.012), CX, Y0 + 0.02 + k * 0.05, 0, fins);
  root.add(fins);
  const hotCap = new Group();
  put(new Mesh(new SphereGeometry(BORE * 1.1, 32, 12, 0, 2 * Math.PI, 0, Math.PI / 2), materials.get("brass")), CX, capInside, 0, hotCap);
  put(cylinder("brass", BORE * 1.1, 0.04), CX, capInside - 0.02, 0, hotCap);
  const heater = put(new Mesh(new TorusGeometry(BORE * 1.25, 0.025, 12, 40), materials.get("brass")), CX, capInside - 0.14, 0, hotCap);
  heater.rotation.x = Math.PI / 2;
  root.add(hotCap);

  // Displacer, and the rod that hangs from it through the middle of the power piston.
  const displacerHeightScene = S * GEOMETRY.displacerLength;
  const displacer = new Group();
  put(cylinder("steel", BORE * 0.92, displacerHeightScene), 0, displacerHeightScene / 2, 0, displacer);
  root.add(displacer);
  const displacerRod = new Group();
  const stem = createRod(new Vector3(), new Vector3(0, 1, 0), 0.02, materials.get("steel"));
  displacerRod.add(stem);
  const displacerLink = rod();
  displacerRod.add(displacerLink);
  const displacerWrist = put(pin(0.03, 0.06), CX, 0, 0, displacerRod);
  root.add(displacerRod);

  // Power piston: crown, two lugs and their wrist pins; two connecting rods.
  const piston = new Group();
  put(cylinder("brass", BORE * 0.98, 0.06), 0, -0.03, 0, piston);
  for (const side of [-1, 1]) {
    put(block("brass", 0.04, PIN_DROP - 0.06, 0.03), 0, -0.06 - (PIN_DROP - 0.06) / 2, side * LUG_Z, piston);
    put(pin(0.025, 0.06), 0, -PIN_DROP, side * LUG_Z, piston);
  }
  root.add(piston);
  const pistonRods = new Group();
  const rodA = rod();
  const rodB = rod();
  pistonRods.add(rodA, rodB);
  root.add(pistonRods);

  // Crankshaft: the shaft and three webs, the displacer's a quarter turn ahead of the piston's.
  const crankshaft = new Group();
  put(pin(0.03, 0.7), CX, CRANK_Y, -0.15, crankshaft);
  const web = (z: number, pinZ: number): Group => {
    const g = new Group();
    put(block("steel", 0.05, CRANK_R + 0.05, 0.02), 0, -CRANK_R / 2, 0, g);
    put(pin(0.02, 0.06), 0, -CRANK_R, pinZ, g);
    put(g, CX, CRANK_Y, z, crankshaft);
    return g;
  };
  const webA = web(LUG_Z - 0.03, 0.03);
  const webB = web(-LUG_Z + 0.03, -0.03);
  const webD = web(0, 0);
  root.add(crankshaft);

  // Flywheel: a rim, a hub, spokes and a brass weight that shows the turning. Its corners stay above the base as it turns.
  const flywheel = new Group();
  put(new Mesh(new TorusGeometry(0.25, 0.03, 12, 48), materials.get("steel")), 0, 0, 0, flywheel);
  put(pin(0.07, 0.07), 0, 0, 0, flywheel);
  put(block("steel", 0.5, 0.04, 0.04), 0, 0, 0, flywheel);
  put(block("steel", 0.04, 0.5, 0.04), 0, 0, 0, flywheel);
  const weight = put(cylinder("brass", 0.05, 0.08), 0.25, 0, 0, flywheel);
  weight.rotation.x = Math.PI / 2;
  put(flywheel, CX, CRANK_Y, FLYWHEEL_Z);

  // Pressure-volume diagram on a board.
  const plot = new LivePlot({ ...PLOT_SIZE, capacity: 200 });
  const board = new Group();
  put(block("wood", 0.84, 0.54, 0.03), 0, 0, 0, board);
  const face = new Mesh(new PlaneGeometry(0.8, 0.5), new MeshBasicMaterial({ map: plot.texture }));
  put(face, 0, 0, 0.0165, board);
  put(board, 0.45, 1.15, 0.1);
  put(block("wood", 0.06, 0.82, 0.06), 0.45, 0.06 + 0.41, 0.1);

  // Cutaway: the glass goes, and the hot and cold gas show how much room each has.
  const gas = new Group();
  const hotGas = put(cylinder("brass", BORE * 0.9, 1), CX, 0, 0, gas);
  const coldGas = put(cylinder("glass", BORE * 0.9, 1), CX, 0, 0, gas);
  gas.visible = false;
  root.add(gas);

  ctx.part("displacer", displacer);
  ctx.part("powerPiston", piston);
  ctx.part("cylinder", casing);
  ctx.part("hotCap", hotCap);
  ctx.part("coolingFins", fins);
  ctx.part("flywheel", flywheel);
  ctx.part("crankshaft", crankshaft);
  ctx.part("pistonRods", pistonRods);
  ctx.part("displacerRod", displacerRod);
  ctx.part("pvDiagram", board);

  // The plot.
  const scratch = { x: new Float64Array(200), y: new Float64Array(200) };
  const volumeScale = (): number => (ctx.units.system === "imperial" ? 1 / CUBIC_INCH : 1e6);
  const pressureScale = (): number => (ctx.units.system === "imperial" ? 1 / PSI : 1 / 1000);
  let lastSeries = plot.addSeries("", "#f0b429");
  let nowSeries = plot.addSeries("", "#4dd0e1");
  let shownVersion = -1;
  let dirty = true;
  const relabel = (): void => {
    const imperial = ctx.units.system === "imperial";
    plot.layout.title = ctx.strings.get("plot.title");
    plot.layout.xLabel = ctx.strings.get(imperial ? "plot.volumeImperial" : "plot.volumeMetric");
    plot.layout.yLabel = ctx.strings.get(imperial ? "plot.pressureImperial" : "plot.pressureMetric");
    plot.series.length = 0;
    lastSeries = plot.addSeries(ctx.strings.get("plot.last"), "#f0b429");
    nowSeries = plot.addSeries(ctx.strings.get("plot.now"), "#4dd0e1");
    dirty = true;
  };
  const fill = (series: typeof lastSeries, loop: StirlingModel["lastLoop"]): void => {
    const kx = volumeScale();
    const ky = pressureScale();
    for (let i = 0; i < loop.length; i++) {
      scratch.x[i] = (loop.volume[i] as number) * kx;
      scratch.y[i] = (loop.pressure[i] as number) * ky;
    }
    series.replace(scratch.x.subarray(0, loop.length), scratch.y.subarray(0, loop.length));
  };
  const redraw = (): void => {
    const kx = volumeScale();
    const ky = pressureScale();
    const { min: v0, max: v1 } = model.volumeRange;
    const { min: p0, max: p1 } = model.pressureRange;
    plot.layout.x = [v0 * kx * 0.97, v1 * kx * 1.03];
    plot.layout.y = [p0 * ky * 0.95, p1 * ky * 1.05];
    fill(lastSeries, model.lastLoop);
    fill(nowSeries, model.currentLoop);
    plot.draw();
  };
  ctx.strings.changes.on(relabel);
  ctx.units.changes.on(relabel);
  relabel();

  const whir = ctx.audio.loop(flywheel, { preset: "whir", rate: 0, gain: 0 });
  const a = new Vector3();
  const b = new Vector3();
  let lastCycles = model.cycles;
  let lastTemperature = Number.NaN;

  const sync = (): void => {
    const theta = model.crankAngle;
    const phi = theta + DISPLACER_LEAD;
    const top = Y0 + S * pistonHeight(theta);
    const under = Y0 + S * displacerHeight(theta);
    const wrist = under - S * DISPLACER_BASE - PIN_DROP;

    piston.position.set(CX, top, 0);
    for (const [link, z] of [[rodA, LUG_Z], [rodB, -LUG_Z]] as const) {
      placeRod(link, a.set(CX, top - PIN_DROP, z), b.set(CX + CRANK_R * Math.sin(theta), CRANK_Y - CRANK_R * Math.cos(theta), z));
    }
    displacer.position.set(CX, under, 0);
    placeRod(stem, a.set(CX, wrist, 0), b.set(CX, under, 0));
    placeRod(displacerLink, a.set(CX, wrist, 0), b.set(CX + CRANK_R * Math.sin(phi), CRANK_Y - CRANK_R * Math.cos(phi), 0));
    displacerWrist.position.y = wrist;
    webA.rotation.z = theta;
    webB.rotation.z = theta;
    webD.rotation.z = phi;
    flywheel.rotation.z = theta;

    const hotHeight = capInside - under - displacerHeightScene;
    hotGas.scale.y = Math.max(0.001, hotHeight);
    hotGas.position.y = capInside - hotHeight / 2;
    const coldHeight = under - top;
    coldGas.scale.y = Math.max(0.001, coldHeight);
    coldGas.position.y = top + coldHeight / 2;

    if (model.loopVersion !== shownVersion || model.hotTemperature !== lastTemperature || dirty) {
      shownVersion = model.loopVersion;
      lastTemperature = model.hotTemperature;
      dirty = false;
      redraw();
    }

    if (model.cycles !== lastCycles) {
      if (ctx.state.playing && model.cycles > lastCycles) ctx.audio.impulse(piston, { preset: "tick", pitch: 0.8 + model.speed / 50, gain: 0.5 });
      lastCycles = model.cycles;
    }
    const sounding = ctx.state.playing && model.running;
    whir.update({ rate: sounding ? model.speed / 20 : 0, gain: sounding ? 0.12 : 0 });
  };
  sync();

  return {
    root,
    sync,
    setCutaway(on) {
      casing.visible = !on;
      gas.visible = on;
    },
  };
}
