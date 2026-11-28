import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Shape, TorusGeometry } from "three";
import type { ExhibitView, ViewContext } from "../types";
import { LAMBDA, SLOTS } from "./model";
import type { GenevaModel } from "./model";

const CENTRE_DISTANCE = 0.5;
const PIN_RADIUS = CENTRE_DISTANCE * LAMBDA;
const WHEEL_RADIUS = 0.46;
const LOCK_RADIUS = 0.2;
const SLOT_HALF_WIDTH = 0.05;
const SLOT_INNER = CENTRE_DISTANCE - PIN_RADIUS - 0.03;
const LOBE = (2 * Math.PI) / SLOTS;
const HEIGHT = 0.85;

/** Outline of the wheel: slots every 60°, concave locking arcs on the lobes between them. Slot 0 points to -x. */
function wheelShape(): Shape {
  const shape = new Shape();
  const steps = 14;
  const edge = (psi: number): number => {
    // Lobe centres sit at slot angle + 30°; the locking disc cuts a concave arc there.
    const delta = psi - Math.PI - LOBE / 2 - Math.round((psi - Math.PI - LOBE / 2) / LOBE) * LOBE;
    const s = CENTRE_DISTANCE * Math.sin(delta);
    if (Math.abs(s) >= LOCK_RADIUS) return WHEEL_RADIUS;
    return Math.min(WHEEL_RADIUS, CENTRE_DISTANCE * Math.cos(delta) - Math.sqrt(LOCK_RADIUS * LOCK_RADIUS - s * s));
  };
  let first = true;
  const line = (r: number, a: number): void => {
    if (first) shape.moveTo(r * Math.cos(a), r * Math.sin(a));
    else shape.lineTo(r * Math.cos(a), r * Math.sin(a));
    first = false;
  };
  for (let i = 0; i < SLOTS; i++) {
    const slot = Math.PI + i * LOBE;
    const half = SLOT_HALF_WIDTH / WHEEL_RADIUS;
    // Go around the slot: outer corner, inner end, other outer corner.
    line(WHEEL_RADIUS, slot - half);
    line(SLOT_INNER, slot - half * 0.6);
    line(SLOT_INNER, slot + half * 0.6);
    line(WHEEL_RADIUS, slot + half);
    for (let j = 1; j < steps; j++) {
      const psi = slot + half + ((LOBE - 2 * half) * j) / steps;
      line(edge(psi), psi);
    }
  }
  shape.closePath();
  return shape;
}

/** The driver's locking disc with a gap where the pin sweeps past. Pin direction is +x at angle 0. */
function lockingShape(): Shape {
  const shape = new Shape();
  const gap = 0.7;
  const inner = 0.1;
  shape.moveTo(inner * Math.cos(-gap), inner * Math.sin(-gap));
  shape.absarc(0, 0, inner, -gap, gap, false);
  shape.absarc(0, 0, LOCK_RADIUS, gap, 2 * Math.PI - gap, false);
  shape.closePath();
  return shape;
}

export function createView(ctx: ViewContext, model: GenevaModel): ExhibitView {
  const { materials } = ctx;
  const root = new Group();

  const baseplate = new Group();
  const plinthBlock = new Mesh(new BoxGeometry(1.6, 0.12, 0.7), materials.get("wood"));
  plinthBlock.position.set(0, 0.06, 0);
  const board = new Mesh(new BoxGeometry(1.6, 1.3, 0.08), materials.get("wood"));
  board.position.set(0, 0.12 + 0.65, -0.2);
  baseplate.add(plinthBlock, board);

  const mech = new Group();
  mech.position.set(0, HEIGHT, -0.12);

  const driverPivot = new Group();
  driverPivot.position.set(-CENTRE_DISTANCE / 2, 0, 0);
  const driver = new Group();
  const crank = new Mesh(new BoxGeometry(PIN_RADIUS + 0.08, 0.06, 0.04), materials.get("brass"));
  crank.position.set((PIN_RADIUS + 0.08) / 2 - 0.04, 0, 0.04);
  const lockingDisc = new Mesh(new ExtrudeGeometry(lockingShape(), { depth: 0.05, bevelEnabled: false }), materials.get("steel"));
  const pin = new Mesh(new CylinderGeometry(0.03, 0.03, 0.12, 12), materials.get("steel"));
  pin.rotation.x = Math.PI / 2;
  pin.position.set(PIN_RADIUS, 0, 0.06);
  const shaft = new Mesh(new CylinderGeometry(0.04, 0.04, 0.2, 12), materials.get("steel"));
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = 0.03;
  driver.add(crank, lockingDisc, pin, shaft);
  driverPivot.add(driver);

  const wheelPivot = new Group();
  wheelPivot.position.set(CENTRE_DISTANCE / 2, 0, 0);
  const wheelGroup = new Group();
  const wheel = new Mesh(new ExtrudeGeometry(wheelShape(), { depth: 0.05, bevelEnabled: false }), materials.get("brass"));
  const slotLining = new Mesh(new BoxGeometry(0.1, 0.014, 0.012), materials.get("steel"));
  slotLining.position.set(-0.3, SLOT_HALF_WIDTH + 0.01, 0.056);
  const wheelShaft = new Mesh(new CylinderGeometry(0.04, 0.04, 0.16, 12), materials.get("steel"));
  wheelShaft.rotation.x = Math.PI / 2;
  wheelShaft.position.z = 0.03;
  wheelGroup.add(wheel, slotLining, wheelShaft);
  wheelPivot.add(wheelGroup);

  const pinPath = new Mesh(new TorusGeometry(PIN_RADIUS, 0.006, 6, 48), materials.get("steel"));
  pinPath.position.set(-CENTRE_DISTANCE / 2, 0, 0.07);
  pinPath.visible = false;

  mech.add(driverPivot, wheelPivot, pinPath);

  const casing = new Mesh(new BoxGeometry(1.7, 1.4, 0.7), materials.get("glass"));
  casing.position.set(0, 0.7, 0);

  root.add(baseplate, mech, casing);

  ctx.part("driver", crank);
  ctx.part("pin", pin);
  ctx.part("wheel", wheel);
  ctx.part("slotLining", slotLining);
  ctx.part("lockingDisc", lockingDisc);
  ctx.part("baseplate", board);
  ctx.part("casing", casing);

  let seenEntries = model.entries;
  let seenExits = model.exits;
  return {
    root,
    sync() {
      driverPivot.rotation.z = model.crankAngle;
      wheelGroup.rotation.z = model.wheelAngle;
      if (model.entries !== seenEntries) {
        seenEntries = model.entries;
        ctx.audio.impulse(pin, { preset: "clank", pitch: 0.8 + 0.05 * (model.entries % 3), gain: 0.7 });
      }
      if (model.exits !== seenExits) {
        seenExits = model.exits;
        ctx.audio.impulse(lockingDisc, { preset: "tick", gain: 0.6 });
      }
    },
    setCutaway(on) {
      casing.visible = !on;
      pinPath.visible = on;
    },
  };
}
