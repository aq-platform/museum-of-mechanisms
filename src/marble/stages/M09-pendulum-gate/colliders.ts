import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { MARBLE, SURFACE } from "../../constants";
import { addRail } from "../../rail";
import type { Rapier, Vec3Like } from "../../types";
import { ENTRY } from "./track";
import type { Track } from "./track";

/** The fixed parts of M09 that marbles touch: rails, tray, funnel and the guard strips along the lower rail. */

/** Half width of the tray floor (m), and half the gap between the guard strips (m): the marble and 4 mm either side. */
export const TRAY_HALF_WIDTH = 0.05;
const GUARD_OFFSET = MARBLE.radius + 0.004;
const GUARD_HALF_THICKNESS = 0.0015;
const GUARD_HALF_HEIGHT = 0.0125;
/** The tray's funnel narrows from the tray width to the guard strips over this stretch before the tray ends (m). */
const FUNNEL_LENGTH = 0.28;

export interface Wall {
  /** Centre line of the wall in (x, z), its height range and its half thickness. */
  readonly from: { x: number; z: number };
  readonly to: { x: number; z: number };
  readonly y: number;
  readonly halfHeight: number;
  readonly halfThickness: number;
}

/**
 * The guard strips: both sides of every segment of the upper rail, which keep a marble that arrives with a little sideways
 * speed from rolling off before the tray, and of the lower rail except the last stretch into the exit.
 */
export function guardWalls(track: Track): Wall[] {
  const walls: Wall[] = [];
  for (const path of [track.upper, track.lower]) {
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i] as Vec3Like;
      const b = path[i + 1] as Vec3Like;
      const phi = Math.atan2(b.z - a.z, b.x - a.x);
      const nx = -Math.sin(phi);
      const nz = Math.cos(phi);
      for (const side of [-1, 1]) {
        walls.push({
          from: { x: a.x + side * GUARD_OFFSET * nx, z: a.z + side * GUARD_OFFSET * nz },
          to: { x: b.x + side * GUARD_OFFSET * nx, z: b.z + side * GUARD_OFFSET * nz },
          y: (a.y + b.y) / 2 + 0.0005,
          halfHeight: GUARD_HALF_HEIGHT,
          halfThickness: GUARD_HALF_THICKNESS,
        });
      }
    }
  }
  return walls;
}

/** The tray walls: a back wall, the sides, and the funnel in to the width of the rail. */
export function trayWalls(track: Track): Wall[] {
  const { start, end } = track.tray;
  const x = ENTRY.position.x;
  const walls: Wall[] = [];
  const funnelFrom = end - 0.02 - FUNNEL_LENGTH;
  for (const side of [-1, 1]) {
    walls.push({
      from: { x: x + side * (TRAY_HALF_WIDTH - 0.004), z: start },
      to: { x: x + side * (TRAY_HALF_WIDTH - 0.004), z: funnelFrom },
      y: track.trayY((start + funnelFrom) / 2),
      halfHeight: 0.03,
      halfThickness: 0.0015,
    });
    walls.push({
      from: { x: x + side * (TRAY_HALF_WIDTH - 0.004), z: funnelFrom },
      to: { x: x + side * GUARD_OFFSET, z: end - 0.02 },
      y: track.trayY(end - 0.12),
      halfHeight: 0.03,
      halfThickness: 0.0015,
    });
  }
  walls.push({
    from: { x: x - TRAY_HALF_WIDTH, z: start - 0.003 },
    to: { x: x + TRAY_HALF_WIDTH, z: start - 0.003 },
    y: track.trayY(start) + 0.04,
    halfHeight: 0.06,
    halfThickness: 0.003,
  });
  return walls;
}

function addWall(rapier: Rapier, world: RAPIER.World, wall: Wall): void {
  const dx = wall.to.x - wall.from.x;
  const dz = wall.to.z - wall.from.z;
  const phi = Math.atan2(dz, dx);
  world.createCollider(
    rapier.ColliderDesc.cuboid(Math.hypot(dx, dz) / 2 + 0.004, wall.halfHeight, wall.halfThickness)
      .setTranslation((wall.from.x + wall.to.x) / 2, wall.y, (wall.from.z + wall.to.z) / 2)
      .setRotation({ x: 0, y: Math.sin(-phi / 2), z: 0, w: Math.cos(-phi / 2) })
      .setFriction(SURFACE.friction)
      .setRestitution(SURFACE.restitution),
  );
}

/** Pitch of the tray floor about x: it falls towards +z. */
export function trayPitch(track: Track): number {
  return Math.atan(track.tray.grade);
}

export function buildFixed(rapier: Rapier, world: RAPIER.World, track: Track): void {
  addRail(rapier, world, track.upper);
  addRail(rapier, world, track.lower, { bank: track.lowerBank });
  const { start, end } = track.tray;
  const pitch = trayPitch(track);
  const middle = (start + end) / 2;
  world.createCollider(
    rapier.ColliderDesc.cuboid(TRAY_HALF_WIDTH, 0.005, (end - start) / 2 / Math.cos(pitch))
      .setTranslation(ENTRY.position.x, track.trayY(middle) - MARBLE.radius - 0.005, middle)
      .setRotation({ x: Math.sin(pitch / 2), y: 0, z: 0, w: Math.cos(pitch / 2) })
      .setFriction(SURFACE.friction)
      .setRestitution(SURFACE.restitution),
  );
  for (const wall of [...trayWalls(track), ...guardWalls(track)]) addWall(rapier, world, wall);
}
