import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector2, Vector3 } from "three";
import { createShaft, Gear, LivePlot, meshedAngle } from "../../lib/parts";
import type { PlotSeries } from "../../lib/parts";
import type { ExhibitView, ViewContext } from "../types";
import {
  angleAtChainArc,
  BARREL_RADIUS,
  chainArcAt,
  chainLengthTotal,
  chainRadiusAt,
  CONE_MIN_RADIUS,
  DESIGN_TORQUE,
  FUSEE_END_ANGLE,
  FUSEE_TURNS,
  OUTPUT_TOLERANCE,
  plainDrumTorque,
  RUN_DOWN_TURNS,
  SPRING_TURNS_FULL,
} from "./model";
import type { FuseeModel } from "./model";
import { createSpiralGeometry, shapeSpiral } from "./spiral";

const TWO_PI = 2 * Math.PI;
const AXIS_Y = 0.5;
const BARREL_X = -0.5;
const CONE_X = 0.4;
/** Axial position of the cone's narrow end, and the advance along the axis per turn of chain. */
const CONE_Z0 = -0.16;
const CONE_PITCH = 0.04;
/** The same for the chain on the barrel. */
const BARREL_Z0 = -0.1;
const BARREL_PITCH = 0.03;
const LINK_LENGTH = 0.012;
const LINK_THICKNESS = 0.006;
const LINK_PITCH = 0.014;
/** The cone's surface lies this far inside the chain's centre line. */
const SURFACE_INSET = 0.004;
const GREAT_WHEEL_TEETH = 60;
const PINION_TEETH = 15;
const GEAR_MODULE = 0.003;
const WHEEL_Z = 0.215;
const SPRING_TURNS_DRAWN = 7;
const PLOT_SIZE = { width: 640, height: 400 };
/** Spacing of the points of the measured curve, in spring turns. */
const PLOT_STEP = RUN_DOWN_TURNS / 160;
const REFERENCE_POINTS = 48;

const coneZ = (angle: number): number => CONE_Z0 + (CONE_PITCH * angle) / TWO_PI;

/** The straight run of chain from the cone to the barrel, tangent to both on their upper sides. */
function leaveGeometry(angle: number, barrel: number, fusee: boolean): { normal: number; from: Vector3; to: Vector3 } {
  const r = chainRadiusAt(angle, fusee);
  const nx = (BARREL_RADIUS - r) / (CONE_X - BARREL_X);
  const ny = Math.sqrt(1 - nx * nx);
  const from = new Vector3(CONE_X + r * nx, AXIS_Y + r * ny, coneZ(angle));
  const to = new Vector3(BARREL_X + BARREL_RADIUS * nx, AXIS_Y + BARREL_RADIUS * ny, BARREL_Z0 + (BARREL_PITCH * barrel) / TWO_PI);
  return { normal: Math.atan2(ny, nx), from, to };
}

/** The cone as a surface of revolution about +z, narrow end first. */
function coneGeometry(): LatheGeometry {
  const points: Vector2[] = [new Vector2(0.001, CONE_Z0 - 0.03), new Vector2(CONE_MIN_RADIUS + 0.014, CONE_Z0 - 0.03), new Vector2(CONE_MIN_RADIUS + 0.014, CONE_Z0 - 0.012)];
  const steps = FUSEE_TURNS * 8;
  for (let i = 0; i <= steps; i++) {
    const angle = (FUSEE_END_ANGLE * i) / steps;
    points.push(new Vector2(chainRadiusAt(angle, true) - SURFACE_INSET, coneZ(angle)));
  }
  const end = chainRadiusAt(FUSEE_END_ANGLE, true);
  points.push(new Vector2(end + 0.012, coneZ(FUSEE_END_ANGLE) + 0.012), new Vector2(end + 0.012, coneZ(FUSEE_END_ANGLE) + 0.03), new Vector2(0.001, coneZ(FUSEE_END_ANGLE) + 0.03));
  const geometry = new LatheGeometry(points, 64);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

export function createView(ctx: ViewContext, model: FuseeModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();
  const machine = new Group();
  machine.position.z = 0.2;
  root.add(machine);

  // Frame: a base and four pillars that carry the two arbors.
  const frame = new Group();
  const base = new Mesh(new BoxGeometry(1.7, 0.06, 0.9), materials.get("wood"));
  base.position.y = 0.03;
  frame.add(base);
  const pillar = (x: number, z: number): void => {
    const p = new Mesh(new BoxGeometry(0.1, AXIS_Y + 0.05 - 0.06, 0.02), materials.get("wood"));
    p.position.set(x, 0.06 + (AXIS_Y + 0.05 - 0.06) / 2, z);
    frame.add(p);
  };
  pillar(BARREL_X, -0.18);
  pillar(BARREL_X, 0.1);
  pillar(CONE_X, -0.22);
  pillar(CONE_X, 0.3);
  machine.add(frame);

  // Barrel: a drum with a lid; the mainspring is inside and shows when the lid is cut away.
  const barrelSpin = new Group();
  const wall = new Mesh(new CylinderGeometry(BARREL_RADIUS - SURFACE_INSET, BARREL_RADIUS - SURFACE_INSET, 0.2, 48, 1, true), materials.get("brass"));
  wall.rotation.x = Math.PI / 2;
  wall.position.z = -0.04;
  const bottom = new Mesh(new CylinderGeometry(BARREL_RADIUS + 0.012, BARREL_RADIUS + 0.012, 0.01, 48), materials.get("brass"));
  bottom.rotation.x = Math.PI / 2;
  bottom.position.z = -0.14;
  const lid = new Group();
  const lidDisc = new Mesh(new CylinderGeometry(BARREL_RADIUS + 0.012, BARREL_RADIUS + 0.012, 0.01, 48), materials.get("brass"));
  lidDisc.rotation.x = Math.PI / 2;
  lid.position.z = 0.065;
  const lidMark = new Mesh(new BoxGeometry(0.014, 0.05, 0.004), materials.get("steel"));
  lidMark.position.set(0, 0.04, 0.007);
  lid.add(lidDisc, lidMark);
  const springGeometry = createSpiralGeometry();
  const mainspring = new Mesh(springGeometry, materials.get("steel"));
  mainspring.position.z = -0.04;
  mainspring.visible = false;
  barrelSpin.add(wall, bottom, lid, mainspring);
  const barrelGroup = new Group();
  barrelGroup.position.set(BARREL_X, AXIS_Y, 0);
  const barrelArbor = createShaft(0.3, 0.012, materials.get("steel"));
  barrelArbor.position.z = -0.04;
  barrelGroup.add(barrelSpin, barrelArbor);
  machine.add(barrelGroup);

  // Fusee: the cone, the plain drum that can replace it, the great wheel and the winding square all turn together.
  const fuseeGroup = new Group();
  fuseeGroup.position.set(CONE_X, AXIS_Y, 0);
  const fuseeSpin = new Group();
  const cone = new Mesh(coneGeometry(), materials.get("brass"));
  const drumLength = coneZ(FUSEE_END_ANGLE) - CONE_Z0;
  const drum = new Mesh(new CylinderGeometry(CONE_MIN_RADIUS - SURFACE_INSET, CONE_MIN_RADIUS - SURFACE_INSET, drumLength, 40), materials.get("brass"));
  drum.rotation.x = Math.PI / 2;
  drum.position.z = CONE_Z0 + drumLength / 2;
  drum.visible = false;
  const fuseeArbor = createShaft(0.6, 0.012, materials.get("steel"));
  fuseeArbor.position.z = 0.03;
  const windingSquare = new Mesh(new BoxGeometry(0.026, 0.026, 0.05), materials.get("steel"));
  windingSquare.position.z = -0.255;
  const greatWheel = new Gear({ teeth: GREAT_WHEEL_TEETH, module: GEAR_MODULE }, materials.get("brass"), { thickness: 0.012, bore: 0.014 });
  greatWheel.mesh.position.z = WHEEL_Z;
  const coneMark = new Mesh(new BoxGeometry(0.012, 0.03, 0.004), materials.get("steel"));
  coneMark.position.set(0, CONE_MIN_RADIUS + 0.005, CONE_Z0 - 0.032);
  fuseeSpin.add(cone, drum, fuseeArbor, windingSquare, greatWheel.mesh, coneMark);
  fuseeGroup.add(fuseeSpin);
  machine.add(fuseeGroup);

  // The first wheel of the going train.
  const pinionSpec = { teeth: PINION_TEETH, module: GEAR_MODULE };
  const pinion = new Gear(pinionSpec, materials.get("steel"), { thickness: 0.012, bore: 0.004 });
  const pinionDistance = ((GREAT_WHEEL_TEETH + PINION_TEETH) * GEAR_MODULE) / 2;
  pinion.mesh.position.set(CONE_X + pinionDistance, AXIS_Y, WHEEL_Z);
  const pinionShaft = createShaft(0.1, 0.005, materials.get("steel"));
  pinionShaft.position.set(CONE_X + pinionDistance, AXIS_Y, WHEEL_Z);
  machine.add(pinion.mesh, pinionShaft);

  // The chain: one instanced link per pitch, long enough for either drive.
  const totalLength = (fusee: boolean): number => {
    const rest = leaveGeometry(0, 0, fusee);
    return chainLengthTotal(fusee) + rest.from.distanceTo(rest.to);
  };
  const lengths = { fusee: totalLength(true), drum: totalLength(false) };
  const linkCount = Math.ceil(Math.max(lengths.fusee, lengths.drum) / LINK_PITCH) + 1;
  const chain = new InstancedMesh(new BoxGeometry(LINK_LENGTH, LINK_THICKNESS, 0.014), materials.get("steel"), linkCount);
  chain.frustumCulled = false;
  // The chain's own origin sits on the arbors' height, so that the links' base shape stays inside the plinth's box.
  chain.position.y = AXIS_Y;
  machine.add(chain);

  // Plot board behind the mechanism.
  const plotBoard = new Group();
  plotBoard.position.set(0, 1.35, -0.7);
  const boardFrame = new Mesh(new BoxGeometry(1.34, 0.89, 0.04), materials.get("wood"));
  const plot = new LivePlot({ ...PLOT_SIZE, x: [0, RUN_DOWN_TURNS], y: [0, 112], capacity: 200 });
  const screen = new Mesh(new PlaneGeometry(1.2, 0.75), new MeshBasicMaterial({ map: plot.texture, toneMapped: false }));
  screen.position.z = 0.022;
  plotBoard.add(boardFrame, screen);
  for (const x of [-0.55, 0.55]) {
    const post = new Mesh(new BoxGeometry(0.06, 0.905, 0.04), materials.get("wood"));
    post.position.set(x, 0.905 / 2 - 1.35, 0);
    plotBoard.add(post);
  }
  root.add(plotBoard);

  ctx.part("frame", frame);
  ctx.part("barrel", barrelGroup);
  ctx.part("mainspring", mainspring);
  ctx.part("fusee", fuseeGroup);
  ctx.part("chain", chain);
  ctx.part("greatWheel", greatWheel.mesh);
  ctx.part("windingSquare", windingSquare);
  ctx.part("plot", plotBoard);

  // The plot: the cone-less curve is the barrel's own torque at each spring state; the measured curve grows as the clock runs.
  let plain!: PlotSeries;
  let measured!: PlotSeries;
  const makeSeries = (): void => {
    plot.series.length = 0;
    plain = plot.addSeries(ctx.strings.get("plot.series.plain"), "#ff9d4d");
    measured = plot.addSeries(ctx.strings.get("plot.series.measured"), "#6ee7a8");
    const high = plot.addSeries(ctx.strings.get("plot.series.band"), "#9aa7b4", 2);
    const low = plot.addSeries("", "#9aa7b4", 2);
    const xs = Array.from({ length: REFERENCE_POINTS + 1 }, (_, i) => (RUN_DOWN_TURNS * i) / REFERENCE_POINTS);
    plain.replace(xs, xs.map((x) => (100 * plainDrumTorque(SPRING_TURNS_FULL - x)) / DESIGN_TORQUE));
    high.replace([0, RUN_DOWN_TURNS], [100 * (1 + OUTPUT_TOLERANCE), 100 * (1 + OUTPUT_TOLERANCE)]);
    low.replace([0, RUN_DOWN_TURNS], [100 * (1 - OUTPUT_TOLERANCE), 100 * (1 - OUTPUT_TOLERANCE)]);
  };
  let lastX = -1;
  let plotDirty = true;
  const labelPlot = (): void => {
    const old = plot.series.length > 0 ? measured : undefined;
    makeSeries();
    if (old !== undefined) for (let i = 0; i < old.length; i++) measured.push(old.x(i), old.y(i));
    plot.layout.title = ctx.strings.get("plot.title");
    plot.layout.xLabel = ctx.strings.get("plot.x");
    plot.layout.yLabel = ctx.strings.get("plot.y");
    plotDirty = true;
  };
  labelPlot();
  ctx.strings.changes.on(labelPlot);

  // Chain layout, redrawn when the cone has turned.
  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const AXIS_Z = new Vector3(0, 0, 1);
  const position = new Vector3();
  const unit = new Vector3(1, 1, 1);
  const gone = new Vector3(0, 0, 0);
  const place = (j: number, x: number, y: number, z: number, angle: number): void => {
    chain.setMatrixAt(j, matrix.compose(position.set(x, y - AXIS_Y, z), rotation.setFromAxisAngle(AXIS_Z, angle), unit));
  };
  const layChain = (): void => {
    const fusee = model.fusee;
    const angle = model.fuseeAngle;
    const barrel = model.barrelAngle / TWO_PI;
    const total = chainLengthTotal(fusee);
    const onCone = total - chainArcAt(angle, fusee);
    const onBarrel = model.barrelAngle * BARREL_RADIUS;
    const leave = leaveGeometry(angle, barrel, fusee);
    const length = fusee ? lengths.fusee : lengths.drum;
    const free = length - onCone - onBarrel;
    const span = Math.atan2(leave.to.y - leave.from.y, leave.to.x - leave.from.x);
    for (let j = 0; j < linkCount; j++) {
      const s = j * LINK_PITCH;
      if (s > length) {
        chain.setMatrixAt(j, matrix.compose(position.set(0, 0, 0), rotation.identity(), gone));
      } else if (s <= onCone) {
        const at = angleAtChainArc(total - s, fusee);
        const a = leave.normal - (at - angle);
        const r = chainRadiusAt(at, fusee);
        place(j, CONE_X + r * Math.cos(a), AXIS_Y + r * Math.sin(a), coneZ(at), a + Math.PI / 2);
      } else if (s <= onCone + free) {
        const t = (s - onCone) / free;
        place(j, leave.from.x + (leave.to.x - leave.from.x) * t, leave.from.y + (leave.to.y - leave.from.y) * t, leave.from.z + (leave.to.z - leave.from.z) * t, span);
      } else {
        const along = s - onCone - free;
        const a = leave.normal + along / BARREL_RADIUS;
        place(j, BARREL_X + BARREL_RADIUS * Math.cos(a), AXIS_Y + BARREL_RADIUS * Math.sin(a), leave.to.z - (BARREL_PITCH * along) / (TWO_PI * BARREL_RADIUS), a + Math.PI / 2);
      }
    }
    chain.instanceMatrix.needsUpdate = true;
  };

  let shownAngle = Number.NaN;
  let shownFusee: boolean | undefined;
  let shownTurns = Number.NaN;
  let lastTooth = Math.floor(model.fuseeAngle / (TWO_PI / GREAT_WHEEL_TEETH));
  let wasWinding = model.winding;
  let wasRunDown = model.runDown;

  const sync = (): void => {
    const angle = model.fuseeAngle;
    const fusee = model.fusee;
    if (angle !== shownAngle || fusee !== shownFusee) {
      shownAngle = angle;
      if (fusee !== shownFusee) {
        shownFusee = fusee;
        cone.visible = fusee;
        drum.visible = !fusee;
      }
      fuseeSpin.rotation.z = angle;
      greatWheel.setAngle(angle);
      pinion.setAngle(meshedAngle(GREAT_WHEEL_TEETH, PINION_TEETH, angle));
      barrelSpin.rotation.z = model.barrelAngle;
      layChain();
    }
    const turns = model.springTurns;
    if (Math.abs(turns - shownTurns) > 0.02 || Number.isNaN(shownTurns)) {
      shownTurns = turns;
      shapeSpiral(springGeometry, { inner: 0.014, outer: BARREL_RADIUS - SURFACE_INSET - 0.002, width: 0.08, thickness: 0.003, turns: SPRING_TURNS_DRAWN, tightness: 1 + (1.2 * turns) / SPRING_TURNS_FULL });
    }

    // Plot: a point each time the spring has run down a little further.
    const x = SPRING_TURNS_FULL - turns;
    if (x < lastX - 1e-9) {
      measured.clear();
      lastX = -1;
      plotDirty = true;
    }
    if (!model.winding && !model.runDown && x >= lastX + PLOT_STEP) {
      lastX = x;
      measured.push(x, (100 * model.outputTorque) / DESIGN_TORQUE);
      plotDirty = true;
    }
    if (plotDirty) {
      plotDirty = false;
      plot.draw();
    }

    // Sound follows the turning: a tick for each tooth of the great wheel, a clank when winding starts or the spring runs down.
    const tooth = Math.floor(angle / (TWO_PI / GREAT_WHEEL_TEETH));
    if (tooth !== lastTooth) {
      lastTooth = tooth;
      ctx.audio.impulse(greatWheel.mesh, { preset: "tick", pitch: model.winding ? 0.7 : 1, gain: model.winding ? 0.35 : 0.5 });
    }
    if (model.winding !== wasWinding || model.runDown !== wasRunDown) {
      wasWinding = model.winding;
      wasRunDown = model.runDown;
      ctx.audio.impulse(barrelGroup, { preset: "clank", pitch: 0.8, gain: 0.5 });
    }
  };
  sync();

  return {
    root,
    sync,
    setCutaway(on) {
      lid.visible = !on;
      mainspring.visible = on;
    },
  };
}
