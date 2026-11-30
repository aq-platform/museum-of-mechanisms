import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { stageLayout } from "../../layout";
import type { StageDefinition, StageInstance, Vec3Like } from "../../types";
import { buildFixed } from "./colliders";
import { GateMonitor, OMEGA, PENDULUM, armAngle, pendulumFrame, tipOffset } from "./gate";
import { ENTRY, EXIT, buildTrack } from "./track";
import { buildView } from "./view";

/**
 * M09, the pendulum gate (spec section 5; R01, R07, R14, R16, R17). Three brass pendulums hang over the gate straight and
 * swing sideways across the rail, each a little behind the one before. A marble can pass a pendulum only while its tip is
 * clear of the rail; when the tip is in the way the marble stops and waits, and the marbles behind it queue.
 */

const layout = stageLayout("M09");
const track = buildTrack();
const frame = pendulumFrame(track);

/** The tips tick as they pass the middle of the rail, each at its own pitch. */
const TICK_PITCHES = [0.85, 1, 1.2] as const;

export const stage: StageDefinition = {
  id: "M09",
  entry: ENTRY,
  exit: EXIT,
  volumes: layout.volumes,
  holdZones: layout.holdZones,
  plate: { position: { x: 3.75, y: 5.55, z: 1.35 }, yaw: 1.25 },
  sound: { pass: { preset: "chime", pitch: 0.9, gain: 0.6 } },
  create(ctx): StageInstance {
    const phase = ctx.rng.range(0, 2 * Math.PI);
    const view = buildView(ctx.rt, ctx.root, track, frame);
    const monitor = new GateMonitor(frame);
    const bodies: RAPIER.RigidBody[] = [];
    let time = 0;
    let previousTips: number[] = frame.pivots.map((_, i) => tipOffset(i, 0, phase));

    const setArms = (setRotation: (body: RAPIER.RigidBody, q: { x: number; y: number; z: number; w: number }) => void): void => {
      bodies.forEach((body, i) => {
        const half = armAngle(i, time, phase) / 2;
        const s = Math.sin(half);
        setRotation(body, { x: frame.dx * s, y: 0, z: frame.dz * s, w: Math.cos(half) });
      });
    };

    const at = (i: number): Vec3Like => {
      const pivot = frame.pivots[i] as Vec3Like;
      return { x: pivot.x, y: pivot.y - PENDULUM.length, z: pivot.z };
    };

    view.pose(0, phase);

    return {
      build(world) {
        buildFixed(ctx.rapier, world, track);
        bodies.length = 0;
        for (const pivot of frame.pivots) {
          const body = world.createRigidBody(
            ctx.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(pivot.x, pivot.y, pivot.z),
          );
          // The arm and tip: a capsule hanging from the pivot. It is the only moving part marbles meet.
          world.createCollider(
            ctx.rapier.ColliderDesc.capsule(PENDULUM.length / 2 - PENDULUM.tip, PENDULUM.tip)
              .setTranslation(0, -PENDULUM.length / 2, 0)
              .setFriction(0)
              .setRestitution(0),
            body,
          );
          bodies.push(body);
        }
        setArms((body, q) => {
          body.setRotation(q, true);
        });
      },
      reset() {
        time = 0;
        monitor.reset();
        previousTips = frame.pivots.map((_, i) => tipOffset(i, 0, phase));
        view.pose(0, phase);
      },
      step(dt) {
        time += dt;
        setArms((body, q) => {
          body.setNextKinematicRotation(q);
        });
        const tips = frame.pivots.map((_, i) => tipOffset(i, time, phase));
        tips.forEach((tip, i) => {
          if ((previousTips[i] as number) < 0 && tip >= 0) {
            ctx.rt.audio.impulse(at(i), { preset: "tick", pitch: TICK_PITCHES[i] as number, gain: 0.35 });
          }
        });
        // Marble positions still belong to the completed physics step. The
        // kinematic targets above take effect only when the world advances.
        monitor.update(
          ctx.marbles().map((m) => {
            const p = m.body.translation();
            const v = m.body.linvel();
            return { id: m.id, position: p, speed: Math.hypot(v.x, v.y, v.z) };
          }),
          previousTips,
          (i) => {
            ctx.rt.audio.impulse(at(i), { preset: "clank", pitch: TICK_PITCHES[i] as number, gain: 0.6 });
          },
        );
        previousTips = tips;
      },
      sync() {
        view.pose(time, phase);
      },
      metrics() {
        const report = monitor.report();
        return {
          gapCrossings: report.gapCrossings,
          grazedCrossings: report.grazedCrossings,
          blockedCrossings: report.blockedCrossings,
          waits: report.waits,
          swingPeriod: (2 * Math.PI) / OMEGA,
          tipReach: PENDULUM.amplitude,
        };
      },
    };
  },
};
