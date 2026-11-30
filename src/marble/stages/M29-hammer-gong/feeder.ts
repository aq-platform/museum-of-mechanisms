import { GRAVITY, MARBLE_MASS } from "../../constants";
import { addRail } from "../../rail";
import type { Box3, StageDefinition, StageInstance, Vec3Like } from "../../types";
import { ENTRY, EXIT } from "./geometry";

/**
 * A test rig for M29: a stand-in for M30 that carries marbles from M29's exit round a long loop and back to its entry, so
 * that a handful of marbles pass M29 over and over, in the worst arrival pattern the machine plan names for it (pairs
 * about a second apart, the pairs four seconds apart). The marbles start spread along the loop in that pattern and a
 * cruise controller holds them at a steady speed on the rail line, as the test fillers do. It is for tests only.
 */

export const FEEDER_SPEED = 0.55;
const CRUISE_GAIN = 6;
const CRUISE_MAX_ACCEL = 1.5;
const GUIDE_STIFFNESS = 400;
const GUIDE_DAMPING = 2 * Math.sqrt(GUIDE_STIFFNESS);
const GUIDE_MAX_ACCEL = 30;
const TUBE = 0.05;
/** Where the first marble of the first pair is when the run starts, in seconds of travel before the entry, and the gaps in the pattern. */
const FIRST_ARRIVAL = 1;
const PAIR_GAP = 1;
const PAIR_PERIOD = 4;

/** The loop in plan view (x, z): out from the exit, round the north of the machine and back to the entry heading south. */
const CORNERS: readonly (readonly [number, number])[] = [
  [EXIT.position.x, EXIT.position.z],
  [4.3, 1.8],
  [4.3, -2.1],
  [0.2, -2.1],
  [0.2, 1],
  [ENTRY.position.x, 1],
  [ENTRY.position.x, ENTRY.position.z],
];
const CHAIKIN_ROUNDS = 3;
/** The loop rises from the exit's height to the entry's over this stretch, level for the last metre. */
const LEVEL_RUN = 1;

function smooth(points: readonly (readonly [number, number])[]): [number, number][] {
  let out = points.map((p) => [...p] as [number, number]);
  for (let r = 0; r < CHAIKIN_ROUNDS; r++) {
    const next: [number, number][] = [out[0] as [number, number]];
    for (let i = 0; i + 1 < out.length; i++) {
      const a = out[i] as [number, number];
      const b = out[i + 1] as [number, number];
      next.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
    }
    next.push(out[out.length - 1] as [number, number]);
    out = next;
  }
  return out;
}

/** The loop's rail line: the marble's centre from M29's exit to M29's entry. */
export function loopPath(): Vec3Like[] {
  const plan = smooth(CORNERS);
  const lengths = [0];
  for (let i = 1; i < plan.length; i++) {
    const a = plan[i - 1] as [number, number];
    const b = plan[i] as [number, number];
    lengths.push((lengths[i - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = lengths[lengths.length - 1] as number;
  const rise = ENTRY.position.y - EXIT.position.y;
  return plan.map((p, i) => {
    const u = Math.min(1, (lengths[i] as number) / (total - LEVEL_RUN));
    return { x: p[0], y: EXIT.position.y + rise * u * u * (3 - 2 * u), z: p[1] };
  });
}

function along(path: readonly Vec3Like[], distance: number): Vec3Like {
  let left = distance;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i] as Vec3Like;
    const b = path[i + 1] as Vec3Like;
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (left <= len || i + 2 === path.length) {
      const t = left / len;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
    }
    left -= len;
  }
  throw new Error("path too short");
}

/** A piece of the loop's rail line: its start, its unit direction and its length. */
interface Segment {
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly length: number;
}

/** The feeder stage (id M30, since it holds the eleven marbles) with the marbles spread along the loop in the worst arrival pattern. */
export function feeder(): StageDefinition {
  const path = loopPath();
  let length = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i] as Vec3Like;
    const b = path[i + 1] as Vec3Like;
    length += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  // Marble k arrives FIRST_ARRIVAL + PAIR_PERIOD * pair + PAIR_GAP * (k % 2) seconds in: that far, at cruise speed, before the end.
  const marbles = Array.from({ length: 11 }, (_, k) => {
    const arrival = FIRST_ARRIVAL + PAIR_PERIOD * Math.floor(k / 2) + PAIR_GAP * (k % 2);
    return along(path, length - FEEDER_SPEED * arrival - 0.15);
  });
  const segments: Segment[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i] as Vec3Like;
    const b = path[i + 1] as Vec3Like;
    const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    segments.push({ ax: a.x, ay: a.y, az: a.z, dx: (b.x - a.x) / length, dy: (b.y - a.y) / length, dz: (b.z - a.z) / length, length });
  }
  const xs = path.map((p) => p.x);
  const zs = path.map((p) => p.z);
  // The loop's volume leaves out M29's own, so that the tracker tells the stage's marbles from the feeder's: the part of the
  // loop north of the entry, and the strip east of the exit where the loop begins.
  const [low, high] = [EXIT.position.y - 0.2, ENTRY.position.y + 0.2];
  const volumes: Box3[] = [
    { min: { x: Math.min(...xs) - 0.1, y: low, z: Math.min(...zs) - 0.1 }, max: { x: Math.max(...xs) + 0.1, y: high, z: ENTRY.position.z } },
    { min: { x: EXIT.position.x, y: low, z: ENTRY.position.z }, max: { x: Math.max(...xs) + 0.1, y: high, z: EXIT.position.z + 0.1 } },
  ];
  return {
    id: "M30",
    entry: EXIT,
    exit: ENTRY,
    volumes,
    holdZones: volumes,
    initialMarbles: marbles,
    plate: { position: { x: 4.4, y: 1.5, z: 0 }, yaw: Math.PI / 2 },
    sound: { pass: { preset: "tick", gain: 0.2 } },
    create(ctx): StageInstance {
      return {
        build(world) {
          addRail(ctx.rapier, world, path);
        },
        step(dt) {
          const k = MARBLE_MASS * dt;
          for (const { body } of ctx.marbles()) {
            const p = body.translation();
            // The nearest point of the rail line within reach, and the rail's direction there.
            let bestDistance = TUBE;
            let found = -1;
            let fx = 0;
            let fy = 0;
            let fz = 0;
            for (let i = 0; i < segments.length; i++) {
              const g = segments[i] as Segment;
              const rx = p.x - g.ax;
              const ry = p.y - g.ay;
              const rz = p.z - g.az;
              const s = Math.min(g.length, Math.max(0, rx * g.dx + ry * g.dy + rz * g.dz));
              const ox = rx - g.dx * s;
              const oy = ry - g.dy * s;
              const oz = rz - g.dz * s;
              const distance = Math.hypot(ox, oy, oz);
              if (distance < bestDistance) {
                bestDistance = distance;
                found = i;
                fx = ox;
                fy = oy;
                fz = oz;
              }
            }
            if (found < 0) continue;
            const g = segments[found] as Segment;
            const v = body.linvel();
            const speed = v.x * g.dx + v.y * g.dy + v.z * g.dz;
            // Cancel gravity along the slope, steer the speed toward the cruise speed, and pull the marble back to the rail line.
            const accel = GRAVITY * g.dy + Math.min(CRUISE_MAX_ACCEL, CRUISE_GAIN * (FEEDER_SPEED - speed));
            const along = fx * g.dx + fy * g.dy + fz * g.dz;
            let gx = -GUIDE_STIFFNESS * (fx - along * g.dx) - GUIDE_DAMPING * (v.x - speed * g.dx);
            let gy = -GUIDE_STIFFNESS * (fy - along * g.dy) - GUIDE_DAMPING * (v.y - speed * g.dy);
            let gz = -GUIDE_STIFFNESS * (fz - along * g.dz) - GUIDE_DAMPING * (v.z - speed * g.dz);
            const size = Math.hypot(gx, gy, gz);
            if (size > GUIDE_MAX_ACCEL) {
              gx *= GUIDE_MAX_ACCEL / size;
              gy *= GUIDE_MAX_ACCEL / size;
              gz *= GUIDE_MAX_ACCEL / size;
            }
            body.applyImpulse({ x: (g.dx * accel + gx) * k, y: (g.dy * accel + gy) * k, z: (g.dz * accel + gz) * k }, true);
          }
        },
      };
    },
  };
}
