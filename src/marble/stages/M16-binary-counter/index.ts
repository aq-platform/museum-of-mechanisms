import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { BoxGeometry, Group, Quaternion, Vector3 } from "three";
import { MARBLE_COUNT, SURFACE } from "../../constants";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition } from "../../types";
import { along, layout, length, path } from "./track";

const SPEED = 0.58;
const FORWARD = new Vector3(0, 0, 1);
const SEGMENTS = ["abcedf", "bc", "abged", "abgcd", "fgbc", "afgcd", "afgecd", "abc"];

/** M16; section 5, R01, R07, R10, R14, R16, R17, R22, R28, R30. */
export const stage: StageDefinition = {
  id: "M16", entry: layout.entry, exit: layout.exit, volumes: layout.volumes,
  plate: { position: { x: -4.4, y: 5.95, z: -0.45 }, yaw: -Math.PI / 2 },
  sound: { pass: { preset: "tick", pitch: 0.8, gain: 0.4 } },
  create(ctx) {
    const mesh = (x: number, y: number, z: number, material: "wood" | "brass" | "steel" | "glass") => {
      const m = ctx.rt.materials.mesh(new BoxGeometry(x, y, z), material);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };
    ctx.root.add(railMesh(path, ctx.rt.materials.get("steel")));
    const base = mesh(1.25, 0.04, 0.55, "wood");
    base.position.set(-3.75, 4.96, -0.65);
    ctx.root.add(base);
    // Three bistable rocker displays, with 1, 2 and 4 brass weight studs.
    const rockers = [0, 1, 2].map((bit) => {
      const g = new Group();
      g.position.set(-4.32, 5.32 + bit * 0.18, -0.65);
      const arm = mesh(0.035, 0.025, 0.25, "brass");
      g.add(arm);
      for (let n = 0; n < 2 ** bit; n++) {
        const stud = mesh(0.045, 0.025, 0.025, "steel");
        stud.position.set(0, 0.025, -0.095 + n * 0.025);
        g.add(stud);
      }
      g.rotation.x = -0.3;
      ctx.root.add(g);
      return g;
    });
    // A glass-covered decimal window, made from seven brass segments.
    const display = new Group();
    display.name = "M16-count-display";
    display.position.set(-4.4, 5.55, -0.22);
    const bars = Object.fromEntries([
      ["a", 0, 0.12], ["b", 0.06, 0.06], ["c", 0.06, -0.06], ["d", 0, -0.12],
      ["e", -0.06, -0.06], ["f", -0.06, 0.06], ["g", 0, 0],
    ].map(([key, z, y]) => {
      const horizontal = key === "a" || key === "d" || key === "g";
      const bar = mesh(0.01, horizontal ? 0.016 : 0.09, horizontal ? 0.1 : 0.016, "brass");
      bar.name = `segment-${key}`;
      bar.position.set(0, Number(y), Number(z));
      display.add(bar);
      return [key, bar];
    }));
    const glass = mesh(0.008, 0.3, 0.18, "glass");
    glass.position.x = -0.015;
    display.add(glass);
    ctx.root.add(display);

    // Each carriage is a pair of escapement fingers. Gravity seats a marble
    // against the forward finger; the rear one takes over on flat sections.
    // Only these moving bodies propel/brake marbles: marble poses/velocities are never assigned.
    const carriages = Array.from({ length: MARBLE_COUNT }, () => {
      const visual = new Group();
      visual.visible = false;
      for (const z of [-0.022, 0.022]) {
        const finger = mesh(0.065, 0.045, 0.008, "brass");
        finger.position.z = z;
        visual.add(finger);
      }
      for (const x of [-0.024, 0.024]) {
        const cheek = mesh(0.008, 0.045, 0.052, "glass");
        cheek.position.x = x;
        visual.add(cheek);
      }
      ctx.root.add(visual);
      return { visual, body: null as RAPIER.RigidBody | null, marble: -1, distance: 0, nextBit: 0, carry: true };
    });
    const bits = [0, 0, 0];
    let counted = 0;
    let elapsed = 0;
    const previous = new Map<number, number>();
    const pose = (distance: number) => {
      const p = along(distance);
      return { point: p.point, rotation: new Quaternion().setFromUnitVectors(FORWARD, p.direction) };
    };
    const redraw = () => {
      const value = bits[0]! + 2 * bits[1]! + 4 * bits[2]!;
      for (const [key, bar] of Object.entries(bars)) bar.visible = SEGMENTS[value]!.includes(key);
    };
    redraw();
    return {
      build(world) {
        addRail(ctx.rapier, world, path);
        for (const c of carriages) {
          c.body = world.createRigidBody(ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(-3.7, 4.93, -0.7));
          for (const z of [-0.022, 0.022]) {
            world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.0325, 0.0225, 0.004)
              .setTranslation(0, 0, z).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), c.body);
          }
          for (const x of [-0.024, 0.024]) {
            world.createCollider(ctx.rapier.ColliderDesc.cuboid(0.004, 0.0225, 0.026)
              .setTranslation(x, 0, 0).setFriction(SURFACE.friction).setRestitution(SURFACE.restitution), c.body);
          }
          c.body.setEnabled(false);
        }
      },
      reset() {
        bits.fill(0); counted = 0; elapsed = 0; previous.clear();
        for (const c of carriages) { c.marble = -1; c.visual.visible = false; }
        rockers.forEach((r) => { r.rotation.x = -0.3; });
        redraw();
      },
      step(dt) {
        elapsed += dt;
        for (const { id, body } of ctx.marbles()) {
          const p = body.translation();
          const before = previous.get(id);
          previous.set(id, p.x);
          if (before === undefined || before < -3.003 || p.x >= -3.003 || Math.abs(p.y - 5.8) > 0.04 || Math.abs(p.z + 0.375) > 0.03) continue;
          const c = carriages.find((c) => c.marble === -1);
          if (!c) throw new Error("M16 escapement capacity exceeded");
          c.marble = id; c.distance = -3 - p.x; c.nextBit = 0; c.carry = true;
          const start = pose(c.distance);
          c.body!.setTranslation(start.point, true); c.body!.setRotation(start.rotation, true); c.body!.setEnabled(true);
        }
        for (const c of carriages) {
          if (c.marble === -1) continue;
          c.distance += SPEED * dt;
          // Separate trip points let each rocker complete its throw before a carry reaches the next.
          const marble = ctx.marbles().find((m) => m.id === c.marble)!;
          const p = marble.body.translation();
          const trip = along(0.4 + c.nextBit * 0.35).point;
          if (c.nextBit < 3 && Math.hypot(p.x - trip.x, p.y - trip.y, p.z - trip.z) < 0.045) {
            const bit = c.nextBit++;
            if (c.carry) {
              bits[bit] = 1 - bits[bit]!;
              c.carry = bits[bit] === 0;
              ctx.rt.audio.impulse(trip, { preset: "clank", pitch: 1.5 + bit * 0.3, gain: 0.15 });
            }
            if (bit === 2) counted++;
            redraw();
          }
          if (c.distance > length + 0.045) { c.body!.setEnabled(false); c.marble = -1; continue; }
          const next = pose(c.distance);
          c.body!.setNextKinematicTranslation(next.point);
          c.body!.setNextKinematicRotation(next.rotation);
        }
        rockers.forEach((r, i) => {
          const target = bits[i] === 1 ? 0.3 : -0.3;
          r.rotation.x += Math.max(-dt * 5, Math.min(dt * 5, target - r.rotation.x));
        });
      },
      sync() {
        for (const c of carriages) {
          c.visual.visible = c.marble !== -1;
          if (c.visual.visible && c.body) { c.visual.position.copy(c.body.translation()); c.visual.quaternion.copy(c.body.rotation()); }
        }
      },
      metrics: () => ({ count: bits[0]! + 2 * bits[1]! + 4 * bits[2]!, bits: [...bits], counted, elapsed }),
    };
  },
};
