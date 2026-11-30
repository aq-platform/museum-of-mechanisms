import { CylinderGeometry, Group, Mesh, Vector3 } from "three";
import type { Material } from "three";
import type { LoopHandle } from "../../../audio/engine";
import { addRail, railMesh } from "../../rail";
import type { StageDefinition, StageInstance } from "../../types";
import { AXIS, CAGE, LAYOUT, SPIRAL, TRACK } from "./geometry";
import type { TrackPoint } from "./helix";

/** Brass mast on the axis of the helix, and how far the arms and the boom reach (m). */
const MAST = { radius: 0.018, bottom: 9.95, top: 11.68 } as const;
const ARM = { radius: 0.006, every: 15, below: 0.035 } as const;
const BOOM = { radius: 0.01, to: 3.3, hangerAt: 2.3 } as const;
/** The rolling sound runs at its nominal rate when the fastest marble moves at this speed (m/s). */
const ROLL_FULL = 0.9;

const STAGE_ID = "M02";

const bank = TRACK.map((p) => p.bank);
const cageBank = CAGE.map((p) => p.bank);

/** A thin brass rod between two points. */
function rod(a: Vector3, b: Vector3, radius: number, material: Material): Mesh {
  const length = a.distanceTo(b);
  const mesh = new Mesh(new CylinderGeometry(radius, radius, length, 10, 1), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Height of the feed rail at `x` (m), by interpolation between its points. */
function railHeightAt(x: number): number {
  for (let i = 1; i < TRACK.length; i++) {
    const a = TRACK[i - 1] as TrackPoint;
    const b = TRACK[i] as TrackPoint;
    if (x <= a.x && x >= b.x) return a.y + ((b.y - a.y) * (a.x - x)) / (a.x - b.x);
  }
  throw new Error(`The feed does not reach x = ${x}`);
}

export const stage: StageDefinition = {
  id: STAGE_ID,
  entry: LAYOUT.entry,
  exit: LAYOUT.exit,
  volumes: LAYOUT.volumes,
  plate: { position: { x: 2.6, y: 11.55, z: 1.6 }, yaw: (70 * Math.PI) / 180 },
  sound: { pass: { preset: "chime", pitch: 1.1, gain: 0.8 } },
  create(ctx): StageInstance {
    const steel = ctx.rt.materials.get("steel");
    const brass = ctx.rt.materials.get("brass");
    ctx.root.add(railMesh(TRACK, steel, { bank }), railMesh(CAGE, steel, { bank: cageBank }));

    const axisAt = (y: number): Vector3 => new Vector3(AXIS.x, y, AXIS.z);
    ctx.root.add(rod(axisAt(MAST.bottom), axisAt(MAST.top), MAST.radius, brass));
    // Arms from the mast to every fifteenth point of the helix, and a boom from its top to the feed with a hanger under it.
    TRACK.forEach((p, i) => {
      if (i % ARM.every !== 0 || Math.abs(Math.hypot(p.x - AXIS.x, p.z - AXIS.z) - SPIRAL.radius) > 1e-6) return;
      ctx.root.add(rod(axisAt(p.y - ARM.below), new Vector3(p.x, p.y - ARM.below, p.z), ARM.radius, brass));
    });
    const boomEnd = new Vector3(BOOM.to, MAST.top, LAYOUT.entry.position.z);
    ctx.root.add(rod(axisAt(MAST.top), boomEnd, BOOM.radius, brass));
    const along = (BOOM.hangerAt - AXIS.x) / (BOOM.to - AXIS.x);
    const hung = new Vector3(BOOM.hangerAt, MAST.top, AXIS.z + (LAYOUT.entry.position.z - AXIS.z) * along);
    ctx.root.add(rod(hung, new Vector3(BOOM.hangerAt, railHeightAt(BOOM.hangerAt) + ARM.below, LAYOUT.entry.position.z), ARM.radius, brass));

    const voice = new Group();
    voice.position.set(AXIS.x, (SPIRAL.entry.y + SPIRAL.exit.y) / 2, AXIS.z);
    ctx.root.add(voice);
    let roll: LoopHandle | null = null;
    let inside = 0;
    let fastest = 0;

    const read = (): void => {
      inside = 0;
      fastest = 0;
      for (const { body } of ctx.marbles()) {
        const p = body.translation();
        if (!LAYOUT.volumes.some((box) =>
          p.x >= box.min.x && p.x <= box.max.x && p.y >= box.min.y && p.y <= box.max.y && p.z >= box.min.z && p.z <= box.max.z,
        )) continue;
        const v = body.linvel();
        inside++;
        fastest = Math.max(fastest, Math.hypot(v.x, v.y, v.z));
      }
    };

    return {
      build(world) {
        addRail(ctx.rapier, world, TRACK, { bank });
        addRail(ctx.rapier, world, CAGE, { bank: cageBank });
      },
      reset() {
        roll?.stop();
        roll = null;
        inside = 0;
        fastest = 0;
      },
      step() {
        read();
      },
      sync() {
        // The sound follows the marbles on the rails and falls silent when the stage is paused.
        const sounding = inside > 0 && ctx.rt.registry.isOperating(ctx.id);
        if (roll === null && !sounding) return;
        roll ??= ctx.rt.audio.loop(voice, { preset: "roll", rate: 0, gain: 0 });
        roll.update(sounding ? { rate: Math.min(1.5, fastest / ROLL_FULL), gain: Math.min(0.5, 0.25 * inside) } : { gain: 0 });
      },
      metrics() {
        return { marblesInside: inside, fastestSpeed: fastest };
      },
    };
  },
};
