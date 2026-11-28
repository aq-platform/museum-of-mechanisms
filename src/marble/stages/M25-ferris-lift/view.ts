import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, TorusGeometry, Vector3 } from "three";
import type { BufferGeometry, Material } from "three";
import { railMesh } from "../../rail";
import type { StageContext } from "../../types";
import type { LiftController } from "./controller";
import {
  AXIS,
  CRADLE,
  CRADLE_PATH,
  GATE_OPEN_OFFSET,
  GATE_POSE,
  GONDOLAS,
  HUB_Y,
  PIN,
  SIDE,
  STOP_LOCAL,
  WHEEL,
  YAW,
  cradleParts,
  cradlePose,
  entryTrack,
  exitTrack,
  walls,
} from "./geometry";
import type { Piece } from "./geometry";

/** Half the distance between the two rims of the wheel (m). */
const RIM_SPAN = 0.15;
/** Half the length of the axle (m). */
const AXLE = 0.34;
const SLAB_TOP = 3.46;

/** Boxes as one instanced mesh. */
function boxes(pieces: readonly Piece[], material: Material): InstancedMesh {
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, pieces.length);
  const matrix = new Matrix4();
  pieces.forEach((p, i) => {
    matrix.compose(p.position, p.rotation, new Vector3(2 * p.half.x, 2 * p.half.y, 2 * p.half.z));
    mesh.setMatrixAt(i, matrix);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/** A mesh that casts a shadow. */
function solid(geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** A beam of square section between two points. */
function beam(from: Vector3, to: Vector3, thickness: number, material: Material): Mesh {
  const length = from.distanceTo(to);
  const mesh = solid(new BoxGeometry(thickness, length, thickness), material);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.clone().sub(from).normalize());
  return mesh;
}

export interface LiftView {
  /** Copies the state of the lift to the meshes. */
  sync(): void;
}

/**
 * The meshes of the lift: the rails and their walls, the stand, the wheel with its rims and spokes, and the four gondola
 * cradles that hang from the rim and stay level as it turns. Everything that can touch a marble is drawn as the colliders are.
 */
export function createView(ctx: StageContext, control: LiftController): LiftView {
  const { materials } = ctx.rt;
  const steel = materials.get("steel");
  const brass = materials.get("brass");
  const wood = materials.get("wood");

  for (const track of [entryTrack(), exitTrack()]) {
    ctx.root.add(railMesh(track.path, steel), boxes(walls(track), brass));
  }

  // The stand: a slab on four posts, and an A-frame each side of the wheel that carries the axle.
  const slab = solid(new BoxGeometry(1.5, 0.06, 3), wood);
  slab.position.set(0.75, SLAB_TOP - 0.03, -3);
  ctx.root.add(slab);
  for (const x of [0.1, 1.4]) {
    for (const z of [-4.35, -1.65]) {
      const post = solid(new BoxGeometry(0.07, SLAB_TOP - 0.06, 0.07), wood);
      post.position.set(x, (SLAB_TOP - 0.06) / 2, z);
      ctx.root.add(post);
    }
  }
  const hub = new Vector3(WHEEL.x, HUB_Y, WHEEL.z);
  for (const along of [-0.3, 0.3]) {
    for (const across of [-0.6, 0.6]) {
      const foot = new Vector3(WHEEL.x, SLAB_TOP, WHEEL.z).addScaledVector(AXIS, along).addScaledVector(SIDE, across);
      ctx.root.add(beam(foot, hub.clone().addScaledVector(AXIS, along), 0.045, wood));
    }
  }

  // The wheel, in a frame whose x axis is the axle, y is up and z is across the wheel.
  const frame = new Group();
  frame.position.copy(hub);
  frame.quaternion.copy(YAW);
  const spin = new Group();
  frame.add(spin);
  const axle = solid(new CylinderGeometry(0.025, 0.025, 2 * AXLE, 16), brass);
  axle.rotation.z = Math.PI / 2;
  frame.add(axle);
  const hubDisc = solid(new CylinderGeometry(0.07, 0.07, 2 * RIM_SPAN, 24), brass);
  hubDisc.rotation.z = Math.PI / 2;
  spin.add(hubDisc);
  for (const side of [-1, 1]) {
    const rim = solid(new TorusGeometry(WHEEL.radius, 0.012, 8, 96).rotateY(Math.PI / 2), brass);
    rim.position.x = side * RIM_SPAN;
    spin.add(rim);
    // Eight spokes to each rim, between the hub and the rim.
    for (let k = 0; k < 8; k++) {
      const angle = (k * Math.PI) / 4;
      const spoke = solid(new BoxGeometry(0.014, WHEEL.radius, 0.014), wood);
      spoke.position.set(side * RIM_SPAN, (-Math.cos(angle) * WHEEL.radius) / 2, (Math.sin(angle) * WHEEL.radius) / 2);
      spoke.rotation.x = -angle;
      spin.add(spoke);
    }
  }
  ctx.root.add(frame);

  // The gondolas. Each cradle hangs by its two cheeks from a cross bar on the axle of its pivot.
  const cradleParts_ = cradleParts();
  const cradles: { group: Group; stop: Mesh }[] = [];
  for (let i = 0; i < GONDOLAS; i++) {
    const group = new Group();
    group.add(railMesh(CRADLE_PATH, steel));
    group.add(boxes(cradleParts_.slice(0, 1), wood), boxes(cradleParts_.slice(1), brass));
    const pivot = WHEEL.hang;
    const pin = solid(new CylinderGeometry(0.008, 0.008, 2 * RIM_SPAN, 12), brass);
    pin.rotation.z = Math.PI / 2;
    pin.position.y = pivot;
    group.add(pin);
    for (const x of [-0.12, 0.12]) {
      const bar = solid(new CylinderGeometry(0.004, 0.004, 0.08, 8), brass);
      bar.rotation.x = Math.PI / 2;
      bar.position.set(x, pivot, 0);
      group.add(bar);
      for (const z of [-0.04, 0.04]) {
        const hanger = solid(new CylinderGeometry(0.004, 0.004, pivot + 0.03, 8), brass);
        hanger.position.set(x, (pivot - 0.03) / 2, z);
        group.add(hanger);
      }
    }
    const board = solid(new BoxGeometry(CRADLE.length + 0.04, 0.008, 0.09), wood);
    board.position.y = -0.03;
    group.add(board);
    const stop = solid(new BoxGeometry(2 * PIN.half.x, 2 * PIN.half.y, 2 * PIN.half.z), brass);
    stop.position.copy(STOP_LOCAL);
    group.add(stop);
    cradles.push({ group, stop });
    ctx.root.add(group);
  }

  const gate = solid(new BoxGeometry(2 * PIN.half.x, 2 * PIN.half.y, 2 * PIN.half.z), brass);
  gate.quaternion.copy(GATE_POSE.rotation);
  ctx.root.add(gate);

  // Sound: a whirr while the wheel turns and a clank each time it comes to a stop at a station.
  const source = { position: { x: hub.x, y: hub.y, z: hub.z } };
  const whirr = ctx.rt.audio.loop(source, { preset: "whir", rate: 0, gain: 0 });
  let lastIndex = control.index;

  return {
    sync() {
      spin.rotation.x = -control.angle();
      cradles.forEach(({ group, stop }, i) => {
        const pose = cradlePose(control.phi(i), control.tips[i] as number);
        group.position.copy(pose.position);
        group.quaternion.copy(pose.rotation);
        stop.position.y = STOP_LOCAL.y + PIN.lift * (control.stops[i] as number);
      });
      gate.position.copy(GATE_POSE.position).addScaledVector(GATE_OPEN_OFFSET, control.gate);

      const turning = control.phase === "moving" && !ctx.rt.registry.isPaused(ctx.id);
      whirr.update({ rate: turning ? 1 : 0, gain: turning ? 0.12 : 0 });
      if (control.index > lastIndex) ctx.rt.audio.impulse(source.position, { preset: "clank", pitch: 0.7, gain: 0.5 });
      lastIndex = control.index;
    },
  };
}

