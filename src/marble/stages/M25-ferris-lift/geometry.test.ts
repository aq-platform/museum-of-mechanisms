import { describe, expect, it } from "vitest";
import { RAIL_SEAT } from "../../rail";
import { stageLayout } from "../../layout";
import { inBox } from "../../tracker";
import type { Vec3Like } from "../../types";
import type { Piece } from "./geometry";
import {
  AXIS,
  CRADLE,
  CRADLE_PATH,
  ENTRY,
  EXIT,
  GONDOLAS,
  HUB_Y,
  PITCH,
  SIDE,
  VOLUMES,
  WHEEL,
  cradleParts,
  cradlePose,
  entryTrack,
  exitTrack,
  stopPose,
  toWorld,
  walls,
} from "./geometry";

const heading = (a: Vec3Like, b: Vec3Like): number => Math.atan2(b.z - a.z, b.x - a.x);
const near = (a: Vec3Like, b: Vec3Like): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe("M25 geometry", () => {
  it("takes its ports and volumes from the layout", () => {
    const layout = stageLayout("M25");
    expect(ENTRY).toBe(layout.entry);
    expect(EXIT).toBe(layout.exit);
    expect(VOLUMES).toBe(layout.volumes);
  });

  it("lifts 2 m between the ports: the cradle at the top is as much higher than the one at the bottom as the exit port is than the entry", () => {
    const bottom = toWorld(cradlePose(0, 0), CRADLE_PATH[0] as Vec3Like);
    const top = toWorld(cradlePose(Math.PI, 0), CRADLE_PATH[1] as Vec3Like);
    expect(cradlePose(Math.PI, 0).position.y - cradlePose(0, 0).position.y).toBeCloseTo(2 * WHEEL.radius, 9);
    expect(EXIT.position.y - ENTRY.position.y).toBe(2);
    // The marble must be able to roll down from the entry to the bottom cradle and from the top cradle to the exit.
    expect(bottom.y).toBeLessThan(ENTRY.position.y);
    expect(top.y).toBeGreaterThan(EXIT.position.y);
  });

  it("starts the entry rail at the entry port, level and heading along the port, and ends it at the bottom cradle", () => {
    const { path } = entryTrack();
    expect(near(path[0] as Vec3Like, ENTRY.position)).toBeLessThan(1e-9);
    const second = path[1] as Vec3Like;
    expect(heading(path[0] as Vec3Like, second)).toBeCloseTo(ENTRY.heading, 6);
    expect(second.y).toBeCloseTo(ENTRY.position.y, 9);
    const bottomWest = toWorld(cradlePose(0, 0), CRADLE_PATH[0] as Vec3Like);
    expect(near(path[path.length - 1] as Vec3Like, bottomWest)).toBeLessThan(0.01);
    expect(Math.abs(heading(path[path.length - 2] as Vec3Like, path[path.length - 1] as Vec3Like) - Math.atan2(AXIS.z, AXIS.x))).toBeLessThan(1e-6);
  });

  it("starts the exit rail at the top cradle and ends it at the exit port, level and heading along the port", () => {
    const { path } = exitTrack();
    const topEast = toWorld(cradlePose(Math.PI, 0), CRADLE_PATH[1] as Vec3Like);
    expect(near(path[0] as Vec3Like, topEast)).toBeLessThan(0.01);
    const last = path[path.length - 1] as Vec3Like;
    const before = path[path.length - 2] as Vec3Like;
    expect(near(last, EXIT.position)).toBeLessThan(1e-9);
    expect(heading(before, last)).toBeCloseTo(EXIT.heading, 6);
    expect(before.y).toBeCloseTo(last.y, 9);
  });

  it("keeps both rails and every part of the wheel inside the stage's volume", () => {
    for (const { path } of [entryTrack(), exitTrack()]) {
      for (const p of path) expect(VOLUMES.some((v) => inBox(p, v)), JSON.stringify(p)).toBe(true);
    }
    // A marble sits on the cradle's rail wherever the wheel turns.
    for (let step = 0; step < 4 * 16; step++) {
      for (let slot = 0; slot < GONDOLAS; slot++) {
        const pose = cradlePose((step / 16) * PITCH + slot * PITCH, 0);
        for (const end of CRADLE_PATH) {
          const p = toWorld(pose, end);
          expect(VOLUMES.some((v) => inBox(p, v)), `${step} ${slot}`).toBe(true);
        }
      }
    }
  });

  it("falls along both rails, never climbs, and a marble can start rolling on each", () => {
    for (const { path } of [entryTrack(), exitTrack()]) {
      for (let i = 1; i < path.length; i++) expect((path[i] as Vec3Like).y).toBeLessThanOrEqual((path[i - 1] as Vec3Like).y + 1e-9);
      expect((path[0] as Vec3Like).y).toBeGreaterThan((path[path.length - 1] as Vec3Like).y);
    }
  });

  it("keeps a cradle level while the wheel turns, and tips it about its east end", () => {
    const flat = cradlePose(1, 0);
    for (const phi of [0, 0.7, 2, 3.5, 5]) {
      expect(cradlePose(phi, 0).rotation.angleTo(flat.rotation)).toBeCloseTo(0, 9);
    }
    const tipped = cradlePose(Math.PI, 1);
    expect(tipped.rotation.angleTo(cradlePose(Math.PI, 0).rotation)).toBeGreaterThan(0.05);
    const east = CRADLE_PATH[1] as Vec3Like;
    expect(near(toWorld(tipped, east), toWorld(cradlePose(Math.PI, 0), east))).toBeLessThan(1e-9);
  });

  it("puts the wheel's axle and the cradles' hangers where the cradles are", () => {
    expect(HUB_Y).toBeCloseTo(WHEEL.bottom + WHEEL.radius + WHEEL.hang, 9);
    const top = cradlePose(Math.PI, 0);
    expect(top.position.y + WHEEL.hang).toBeCloseTo(HUB_Y + WHEEL.radius, 2);
    expect(Math.abs(SIDE.dot(AXIS))).toBeLessThan(1e-12);
  });

  it("lifts the stop clear above a marble to let it go, and puts it across the marble's equator when closed", () => {
    const cradle = cradlePose(0, 0);
    const closed = stopPose(cradle, 0).position;
    const open = stopPose(cradle, 1).position;
    expect(open.y - closed.y).toBeGreaterThan(0.025);
    const rail = toWorld(cradle, { x: CRADLE.stopX, y: -CRADLE.stopX * Math.tan((3 * Math.PI) / 180), z: 0 });
    expect(closed.y - rail.y).toBeGreaterThan(0);
    expect(closed.y - rail.y).toBeLessThan(0.0125);
  });

  it("builds walls beside the bends, and a floor in the cradle a hair below a marble seated on the rods", () => {
    for (const track of [entryTrack(), exitTrack()]) {
      const pieces = walls(track);
      expect(pieces.length).toBeGreaterThan(0);
      expect(pieces.length).toBeLessThanOrEqual(2 * (track.path.length - 1));
    }
    const floor = cradleParts()[0] as Piece;
    // The rods put a marble's centre RAIL_SEAT above their plane; its foot is then 1.25 cm below the marble line.
    expect(floor.position.y + floor.half.y).toBeCloseTo(-0.0135, 6);
    expect(RAIL_SEAT - 0.0138).toBeLessThan(1e-3);
    for (const piece of cradleParts()) expect(piece.half.x).toBeGreaterThan(0);
  });
});
