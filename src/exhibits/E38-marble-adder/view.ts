import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SphereGeometry, TorusGeometry } from "three";
import { createTextTexture, MONO_STACK } from "../../core/text-texture";
import type { ExhibitView, ViewContext } from "../types";
import {
  BITS,
  CARRY,
  CARRY_LENGTH,
  DATA_BITS,
  EXIT_OFFSET,
  EXIT_RISE,
  FEED,
  FEED_HEIGHT,
  MARBLE_RADIUS,
  TRAY_Y,
  landX,
  landY,
  outDrop,
} from "./model";
import type { AdderModel } from "./model";

const R = MARBLE_RADIUS;
const BAR_HALF = 0.09;
const BAR_THICKNESS = 0.012;
const PIVOT_DROP = BAR_THICKNESS / 2 + R;
const HOPPER_TUBE = 0.12;
const BOARD_Z = -0.12;
const WEIGHTS = ["1", "2", "4", "8", "16"] as const;

export function createView(ctx: ViewContext, model: AdderModel): ExhibitView {
  const { materials } = ctx;
  const brass = materials.get("brass");
  const steel = materials.get("steel");
  const wood = materials.get("wood");
  const glass = materials.get("glass");
  const root = new Group();

  const backboard = new Mesh(new BoxGeometry(1.7, 1.84, 0.03), wood);
  backboard.position.set(0, 1, BOARD_Z);
  root.add(backboard);
  ctx.part("backboard", backboard);

  const tray = new Mesh(new BoxGeometry(1.6, 0.05, 0.14), steel);
  tray.position.set(0, TRAY_Y - R - 0.025, 0);
  root.add(tray);
  ctx.part("tray", tray);

  const casing = new Mesh(new BoxGeometry(1.7, 1.84, 0.01), glass);
  casing.position.set(0, 1, 0.16);
  root.add(casing);
  ctx.part("casing", casing);

  // Weights of the five rockers, painted on the backboard under each one.
  for (let j = 0; j < BITS; j++) {
    const text = createTextTexture(WEIGHTS[j] as string, { width: 128, height: 64, fontSize: 44, bold: true, align: "center", color: "#f3e3a8", background: "#3a2a18", family: MONO_STACK });
    const material = new MeshBasicMaterial({ map: text.texture });
    const label = new Mesh(new PlaneGeometry(0.1, 0.05), material);
    label.position.set(landX(j), landY(j) - 0.14, BOARD_Z + 0.0165);
    root.add(label);
  }

  // Rockers: a tilting bar on a pin, with rails that keep the marble on it.
  const rockers: Group[] = [];
  for (let j = 0; j < BITS; j++) {
    const rocker = new Group();
    rocker.position.set(landX(j), landY(j) - PIVOT_DROP, 0);
    rocker.add(new Mesh(new BoxGeometry(2 * BAR_HALF, BAR_THICKNESS, 0.06), brass));
    for (const z of [-0.036, 0.036]) {
      const rail = new Mesh(new BoxGeometry(2 * BAR_HALF, 0.03, 0.008), brass);
      rail.position.set(0, 0.012, z);
      rocker.add(rail);
    }
    const pin = new Mesh(new CylinderGeometry(0.012, 0.012, 0.1, 12), steel);
    pin.rotation.x = Math.PI / 2;
    rocker.add(pin);
    root.add(rocker);
    ctx.part("rocker", rocker);
    rockers.push(rocker);
  }

  // Carry chutes: a plank with two rails, laid along the path a carried marble rolls.
  for (let k = 1; k < BITS; k++) {
    const x0 = landX(k - 1) - EXIT_OFFSET;
    const y0 = landY(k - 1) + EXIT_RISE;
    const dx = landX(k) - x0;
    const dy = landY(k) - y0;
    const chute = new Group();
    chute.position.set((x0 + landX(k)) / 2 + (-dy / CARRY_LENGTH) * (R + 0.006), (y0 + landY(k)) / 2 + (dx / CARRY_LENGTH) * (R + 0.006), 0);
    chute.rotation.z = Math.atan2(dy, dx);
    chute.add(new Mesh(new BoxGeometry(CARRY_LENGTH + 0.04, 0.012, 0.05), steel));
    for (const z of [-0.028, 0.028]) {
      const rail = new Mesh(new BoxGeometry(CARRY_LENGTH + 0.04, 0.03, 0.006), steel);
      rail.position.set(0, 0.012, z);
      chute.add(rail);
    }
    root.add(chute);
    ctx.part("carryChute", chute);
  }

  // Glass drop tubes take a marble from the right of each rocker down to the tray.
  for (let j = 0; j < BITS; j++) {
    const drop = outDrop(j) + R;
    const tube = new Mesh(new CylinderGeometry(R + 0.012, R + 0.012, drop, 16, 1, true), glass);
    tube.position.set(landX(j) + EXIT_OFFSET, TRAY_Y + drop / 2 - R, 0);
    root.add(tube);
    ctx.part("dropTube", tube);
  }

  // Hoppers: a glass tube above bits 0-3 that holds the marble of a set bit of B.
  const outletY = (j: number): number => landY(j) + FEED_HEIGHT;
  for (let j = 0; j < DATA_BITS; j++) {
    const hopper = new Group();
    hopper.position.set(landX(j), outletY(j) - R, 0);
    const tube = new Mesh(new CylinderGeometry(R + 0.01, R + 0.01, HOPPER_TUBE, 16, 1, true), glass);
    tube.position.y = HOPPER_TUBE / 2;
    const collar = new Mesh(new TorusGeometry(R + 0.008, 0.006, 8, 20), brass);
    collar.rotation.x = Math.PI / 2;
    const cap = new Mesh(new TorusGeometry(R + 0.012, 0.007, 8, 20), brass);
    cap.rotation.x = Math.PI / 2;
    cap.position.y = HOPPER_TUBE;
    hopper.add(tube, collar, cap);
    root.add(hopper);
    ctx.part("hopper", hopper);
  }

  // Hidden in the cutaway: the loader that tips each rocker to the bit of A, behind the rockers.
  const loader = new Group();
  loader.visible = false;
  const rack = new Mesh(new BoxGeometry(1.5, 0.03, 0.03), steel);
  rack.position.set(0, landY(0) - PIVOT_DROP + 0.12, BOARD_Z + 0.04);
  loader.add(rack);
  for (let j = 0; j < DATA_BITS; j++) {
    const finger = new Mesh(new BoxGeometry(0.025, landY(0) - landY(j) + 0.12, 0.02), steel);
    finger.position.set(landX(j) - BAR_HALF + 0.02, (landY(0) + 0.12 + landY(j)) / 2 - PIVOT_DROP, BOARD_Z + 0.04);
    loader.add(finger);
  }
  root.add(loader);
  ctx.part("loader", loader);

  // Marbles. Idle ones rest inside the tray, out of sight.
  const marbleGeometry = new SphereGeometry(R, 16, 12);
  const makeMarble = (): Mesh => {
    const marble = new Mesh(marbleGeometry, steel);
    marble.position.copy(tray.position);
    root.add(marble);
    ctx.part("marble", marble);
    return marble;
  };
  const flying = model.marbles.map(makeMarble);
  const waiting = Array.from({ length: DATA_BITS }, makeMarble);

  let lastStates = Array.from({ length: BITS }, (_, j) => model.rockerState(j));
  let lastCollected = model.marblesCollected;

  const place = (mesh: Mesh, x: number, y: number): void => {
    mesh.position.set(x, y, 0);
  };

  return {
    root,
    sync() {
      for (let j = 0; j < BITS; j++) (rockers[j] as Group).rotation.z = model.rockerAngle(j);
      for (let j = 0; j < DATA_BITS; j++) {
        const mesh = waiting[j] as Mesh;
        if (model.hopperLoaded(j)) place(mesh, landX(j), outletY(j));
        else mesh.position.copy(tray.position);
      }
      model.marbles.forEach((marble, i) => {
        const mesh = flying[i] as Mesh;
        if (!marble.active) {
          mesh.position.copy(tray.position);
          return;
        }
        const s = model.progress(marble);
        const s2 = s * s;
        const j = marble.bit;
        if (marble.kind === FEED) place(mesh, landX(j), landY(j) + FEED_HEIGHT * (1 - s2));
        else if (marble.kind === CARRY) {
          const x0 = landX(j - 1) - EXIT_OFFSET;
          const y0 = landY(j - 1) + EXIT_RISE;
          place(mesh, x0 + (landX(j) - x0) * s2, y0 + (landY(j) - y0) * s2);
        } else place(mesh, landX(j) + EXIT_OFFSET, landY(j) + EXIT_RISE - outDrop(j) * s2);
      });

      // Sound follows the motion: a tick when a rocker tips, a clank when a marble reaches the tray.
      const states = Array.from({ length: BITS }, (_, j) => model.rockerState(j));
      for (let j = 0; j < BITS; j++) {
        if (states[j] !== lastStates[j]) ctx.audio.impulse(rockers[j] as Group, { preset: "tick", pitch: 0.8 + 0.1 * j, gain: 0.7 });
      }
      lastStates = states;
      if (model.marblesCollected !== lastCollected) {
        lastCollected = model.marblesCollected;
        ctx.audio.impulse(tray, { preset: "clank", gain: 0.5 });
      }
    },
    setCutaway(on) {
      casing.visible = !on;
      loader.visible = on;
    },
  };
}
