import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, SphereGeometry, Vector3 } from "three";
import type { LoopHandle } from "../../../audio/engine";
import { SURFACE } from "../../constants";
import { RAIL_SEAT, addRail, railMesh } from "../../rail";
import type { StageDefinition, StageInstance, Vec3Like } from "../../types";
import { stageLayout } from "../../layout";
import { ENTRY, EXIT, GUARD, WAVES, guardWires, wavePath, wavePathBank } from "./track";

/**
 * M14 Wave track (spec section 5): a marble crosses five undulations without stalling. The rail falls 0.6 m between the
 * ports with five humps laid over the fall; the marble pays for each climb with the fall before it. A flyball governor
 * beside the track turns with the fastest marble and brakes anything faster than `CAP`, so the marble reaches the exit
 * port inside the port speed range however fast it came in. Two guard wires keep a marble on the rods through the turn.
 * Above about 0.8 m/s a marble on a rail of this fineness leaves it, which is why the cap is well under that.
 */

const layout = stageLayout("M14");

/** The governor lets a marble go no faster than this on the track (m/s); below the port maximum of 0.8. */
export const CAP = 0.7;
/** The governor's braking: deceleration per m/s over the cap (1/s), and its limit (m/s²). */
const BRAKE_GAIN = 100;
const BRAKE_MAX = 30;
/** A marble is on the track when its centre is this close to the rail's centre line (m). */
const TRACK_REACH = 0.05;

/** The flyball governor: spindle position, size, and how fast it spins and spreads with the marble's speed. */
const GOVERNOR = { x: -1.72, z: 0.75, floor: 4.62, height: 0.3, arm: 0.09, spinPerSpeed: 40, relax: 0.3 } as const;
const SOUND_EVERY = 6;

interface Segment {
  readonly a: Vector3;
  readonly dir: Vector3;
  readonly length: number;
}

export const stage: StageDefinition = {
  id: "M14",
  entry: ENTRY,
  exit: EXIT,
  volumes: layout.volumes,
  plate: { position: { x: -3.12, y: 4.95, z: 0.75 }, yaw: -Math.PI / 2 },
  sound: { pass: { preset: "tick", pitch: 1.1, gain: 0.6 } },
  create(ctx): StageInstance {
    const { materials } = ctx.rt;
    const path = wavePath();
    const bank = wavePathBank(path);
    const guards = guardWires(path, bank);
    const segments: Segment[] = [];
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i] as Vec3Like;
      const b = path[i + 1] as Vec3Like;
      const d = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
      const length = d.length();
      segments.push({ a: new Vector3(a.x, a.y, a.z), dir: d.divideScalar(length), length });
    }
    const [box] = layout.volumes;
    const centre = { x: -2.25, y: 5.1, z: 0.75 };

    // Meshes: the rail, a wooden bed with posts under the rail, brass ties across it and the flyball governor.
    const matrix = new Matrix4();
    const quaternion = new Quaternion();
    ctx.root.add(railMesh(path, materials.get("steel"), { bank }));

    const guardMesh = new InstancedMesh(new CylinderGeometry(GUARD.radius, GUARD.radius, 1, 6), materials.get("brass"), guards.length);
    guards.forEach((g, n) => {
      guardMesh.setMatrixAt(n, matrix.compose(g.mid, g.quaternion, new Vector3(1, g.length, 1)));
    });
    guardMesh.castShadow = true;
    ctx.root.add(guardMesh);

    const bed = new Mesh(new BoxGeometry(1.2, 0.02, 1.46), materials.get("wood"));
    bed.position.set(centre.x, 4.61, centre.z);
    bed.castShadow = true;
    bed.receiveShadow = true;
    ctx.root.add(bed);

    const place = (mesh: InstancedMesh, n: number, position: Vector3, yaw: number, scale: Vector3): void => {
      quaternion.setFromAxisAngle(new Vector3(0, 1, 0), yaw);
      mesh.setMatrixAt(n, matrix.compose(position, quaternion, scale));
    };

    const postEvery = 12;
    const posts = path.filter((_, i) => i % postEvery === 0 || i === path.length - 1);
    const postMesh = new InstancedMesh(new CylinderGeometry(0.006, 0.006, 1, 8), materials.get("wood"), posts.length);
    posts.forEach((p, n) => {
      const top = p.y - RAIL_SEAT - 0.004;
      const height = top - 4.62;
      place(postMesh, n, new Vector3(p.x, 4.62 + height / 2, p.z), 0, new Vector3(1, height, 1));
    });
    postMesh.castShadow = true;
    ctx.root.add(postMesh);

    const ties = path.filter((_, i) => i % 6 === 3);
    const tieMesh = new InstancedMesh(new BoxGeometry(0.034, 0.004, 0.008), materials.get("brass"), ties.length);
    ties.forEach((p, n) => {
      const i = Math.min(path.length - 2, path.indexOf(p));
      const dir = (segments[i] as Segment).dir;
      place(tieMesh, n, new Vector3(p.x, p.y - RAIL_SEAT - 0.003, p.z), Math.atan2(-dir.x, -dir.z), new Vector3(1, 1, 1));
    });
    tieMesh.castShadow = true;
    ctx.root.add(tieMesh);

    const governor = new Group();
    governor.position.set(GOVERNOR.x, GOVERNOR.floor, GOVERNOR.z);
    const spindle = new Mesh(new CylinderGeometry(0.008, 0.008, GOVERNOR.height, 12), materials.get("brass"));
    spindle.position.y = GOVERNOR.height / 2;
    const foot = new Mesh(new CylinderGeometry(0.05, 0.06, 0.02, 20), materials.get("brass"));
    foot.position.y = 0.01;
    const spinner = new Group();
    spinner.position.y = GOVERNOR.height;
    const hinges: Group[] = [];
    for (const side of [1, -1]) {
      const hinge = new Group();
      hinge.scale.x = side;
      const arm = new Mesh(new CylinderGeometry(0.003, 0.003, GOVERNOR.arm, 6), materials.get("steel"));
      arm.position.y = -GOVERNOR.arm / 2;
      const ball = new Mesh(new SphereGeometry(0.016, 16, 12), materials.get("brass"));
      ball.position.y = -GOVERNOR.arm;
      hinge.add(arm, ball);
      for (const m of [arm, ball]) m.castShadow = true;
      hinges.push(hinge);
      spinner.add(hinge);
    }
    governor.add(foot, spindle, spinner);
    for (const m of [foot, spindle]) m.castShadow = true;
    ctx.root.add(governor);

    // State.
    let spin = 0;
    let angle = 0;
    let fastest = 0;
    let onTrack = 0;
    let ticks = 0;
    let roll: LoopHandle | null = null;
    const source = { position: centre };

    const nearest = (p: Vec3Like): Segment | null => {
      let best: Segment | null = null;
      let bestDistance = TRACK_REACH;
      const rel = new Vector3();
      for (const s of segments) {
        rel.set(p.x - s.a.x, p.y - s.a.y, p.z - s.a.z);
        const along = rel.dot(s.dir);
        if (along < 0 || along > s.length) continue;
        const distance = rel.addScaledVector(s.dir, -along).length();
        if (distance < bestDistance) {
          best = s;
          bestDistance = distance;
        }
      }
      return best;
    };

    const stopRoll = (): void => {
      roll?.stop();
      roll = null;
    };

    return {
      build(world) {
        const body = addRail(ctx.rapier, world, path, { bank });
        for (const g of guards) {
          const desc = ctx.rapier.ColliderDesc.capsule(g.length / 2, GUARD.radius)
            .setTranslation(g.mid.x, g.mid.y, g.mid.z)
            .setRotation({ x: g.quaternion.x, y: g.quaternion.y, z: g.quaternion.z, w: g.quaternion.w })
            .setFriction(SURFACE.friction)
            .setRestitution(SURFACE.restitution);
          world.createCollider(desc, body);
        }
      },
      reset() {
        spin = 0;
        angle = 0;
        fastest = 0;
        onTrack = 0;
        ticks = 0;
        stopRoll();
      },
      step(dt) {
        fastest = 0;
        onTrack = 0;
        for (const { body } of ctx.marbles()) {
          const p = body.translation();
          if (box === undefined || p.x < box.min.x || p.x > box.max.x || p.z < box.min.z || p.z > box.max.z) continue;
          if (nearest(p) === null) continue;
          onTrack++;
          const v = body.linvel();
          const speed = Math.hypot(v.x, v.y, v.z);
          fastest = Math.max(fastest, speed);
          if (speed > CAP) {
            // The governor's brake: a shoe on the marble, proportional to the excess speed. It slows the spin with the
            // travel, or friction on the rail would turn the spin back into speed.
            const keep = 1 - Math.min(BRAKE_MAX, BRAKE_GAIN * (speed - CAP)) * dt / speed;
            const w = body.angvel();
            body.setLinvel({ x: v.x * keep, y: v.y * keep, z: v.z * keep }, true);
            body.setAngvel({ x: w.x * keep, y: w.y * keep, z: w.z * keep }, true);
          }
        }
        // The governor turns with the fastest marble, lagging a little behind it.
        spin += (fastest * GOVERNOR.spinPerSpeed - spin) * Math.min(1, dt / GOVERNOR.relax);
        angle += spin * dt;
        if (++ticks % SOUND_EVERY === 0) {
          if (onTrack === 0) stopRoll();
          else if (roll === null) roll = ctx.rt.audio.loop(source, { preset: "roll", rate: fastest / CAP, gain: 0.4 });
          else roll.update({ rate: fastest / CAP });
        }
      },
      sync() {
        spinner.rotation.y = angle;
        const lift = 0.3 + 0.7 * Math.min(1, spin / (CAP * GOVERNOR.spinPerSpeed));
        for (const h of hinges) h.rotation.z = lift;
      },
      metrics() {
        return { marblesOnTrack: onTrack, fastestSpeed: fastest, governorSpin: spin, undulations: WAVES };
      },
    };
  },
};
