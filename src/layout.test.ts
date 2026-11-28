import { describe, expect, it } from "vitest";
import { EXHIBITS } from "./catalog";
import {
  CAMERA,
  DOOR,
  HALLS,
  LOBBY,
  MACHINE,
  MEZZANINE,
  MIN_ROTUNDA_MARGIN,
  PLINTHS,
  ROTUNDA,
  ROTUNDA_OPENINGS,
  STAIRCASES,
  VISITOR_START,
  distanceToRect,
  footprint,
  hallToWorld,
  insideHall,
  plinthOf,
  worldToHall,
} from "./layout";

const hallOf = (id: string): (typeof HALLS)[number] => HALLS.find((h) => h.id === id) as (typeof HALLS)[number];

describe("layout", () => {
  it("has a plinth with a position and a size limit for every one of the 40 exhibits, in order", () => {
    expect(PLINTHS).toHaveLength(40);
    expect(PLINTHS.map((p) => p.id)).toEqual(EXHIBITS.map((e) => e.id));
    for (const p of PLINTHS) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
      for (const box of [p.sizeLimit.assembled, p.sizeLimit.exploded]) {
        expect(box.width).toBeGreaterThan(0);
        expect(box.height).toBeGreaterThan(0);
        expect(box.depth).toBeGreaterThan(0);
        expect(box.height).toBeLessThan(5);
      }
      expect(p.plinth.height).toBeGreaterThan(0);
    }
    expect(plinthOf("E07")?.id).toBe("E07");
    expect(plinthOf("E99")).toBeUndefined();
  });

  it("puts eight exhibits in each of five halls, in exhibit order", () => {
    expect(HALLS).toHaveLength(5);
    HALLS.forEach((h, i) => {
      const ids = PLINTHS.filter((p) => p.hall === h.id).map((p) => p.id);
      expect(ids).toEqual(EXHIBITS.slice(i * 8, i * 8 + 8).map((e) => e.id));
    });
  });

  it("keeps every plinth and its whole footprint inside its hall", () => {
    for (const p of PLINTHS) {
      const h = hallOf(p.hall);
      const f = footprint(p);
      const { u, v } = worldToHall(h, p);
      expect(u).toBeCloseTo(p.u, 9);
      expect(v).toBeCloseTo(p.v, 9);
      expect(u - f.halfDepth).toBeGreaterThan(h.uMin + CAMERA.clearance);
      expect(u + f.halfDepth).toBeLessThan(h.uMax - CAMERA.clearance);
      expect(Math.abs(v) + f.halfWidth).toBeLessThan(h.halfWidth - CAMERA.clearance);
    }
  });

  it("keeps the footprints of different exhibits at least 0.6 m apart", () => {
    for (const a of PLINTHS) {
      for (const b of PLINTHS) {
        if (a.id >= b.id || a.hall !== b.hall) continue;
        const fa = footprint(a);
        const fb = footprint(b);
        const gapU = Math.abs(a.u - b.u) - (fa.halfDepth + fb.halfDepth);
        const gapV = Math.abs(a.v - b.v) - (fa.halfWidth + fb.halfWidth);
        expect(Math.max(gapU, gapV), `${a.id} and ${b.id}`).toBeGreaterThanOrEqual(2 * CAMERA.clearance);
      }
    }
  });

  it("gives each plinth a clear camera arc of at least 40 degrees at radius 2.5-4 m, nothing within 0.3 m", () => {
    for (const p of PLINTHS) {
      expect(p.view.radiusMin).toBe(CAMERA.radiusMin);
      expect(p.view.radiusMax).toBe(CAMERA.radiusMax);
      expect(p.view.spanDeg, p.id).toBeGreaterThanOrEqual(CAMERA.arcMinDeg);
      // The middle of the arc really is clear at both ends of the radius range.
      const h = hallOf(p.hall);
      for (const r of [CAMERA.radiusMin, 3, CAMERA.radiusMax]) {
        const point = { x: p.x + r * Math.cos(p.view.yaw), z: p.z + r * Math.sin(p.view.yaw) };
        expect(insideHall(h, point, CAMERA.clearance), `${p.id} r=${r}`).toBe(true);
        for (const other of PLINTHS) expect(distanceToRect(point, footprint(other)), `${p.id} r=${r} vs ${other.id}`).toBeGreaterThanOrEqual(CAMERA.clearance);
      }
    }
  });

  it("gives E19, E32, E24 and the showpiece exploded views larger size limits", () => {
    const standard = plinthOf("E01")?.sizeLimit.assembled;
    expect(standard).toBeDefined();
    const longest = (id: string): number => {
      const b = (plinthOf(id) as NonNullable<ReturnType<typeof plinthOf>>).sizeLimit.assembled;
      return Math.max(b.width, b.depth);
    };
    expect(longest("E19")).toBeGreaterThanOrEqual(6);
    expect(longest("E32")).toBeGreaterThanOrEqual(6);
    expect(plinthOf("E24")?.sizeLimit.assembled.width).toBeGreaterThanOrEqual(2.5 * 1.2);
    for (const e of EXHIBITS) {
      const s = (plinthOf(e.id) as NonNullable<ReturnType<typeof plinthOf>>).sizeLimit;
      if (e.showpiece) {
        expect(s.exploded.width * s.exploded.depth * s.exploded.height, e.id).toBeGreaterThan(
          s.assembled.width * s.assembled.depth * s.assembled.height,
        );
      } else {
        expect(s.exploded).toEqual(s.assembled);
      }
    }
  });

  it("sizes the rotunda so the mezzanine frames the 12 m machine", () => {
    expect(MACHINE.height).toBe(12);
    expect(ROTUNDA.radius).toBeGreaterThanOrEqual(MACHINE.radius + MIN_ROTUNDA_MARGIN);
    expect(MEZZANINE.height).toBe(5);
    expect(MEZZANINE.railingRadius).toBeGreaterThan(MACHINE.radius);
    expect(MEZZANINE.railingRadius).toBeLessThan(ROTUNDA.radius);
    expect(MEZZANINE.height).toBeGreaterThan(DOOR.height);
    expect(CAMERA.fovDeg).toBe(60);
  });

  it("opens six doorways 60 degrees apart, with halls that do not overlap each other or the lobby", () => {
    expect(ROTUNDA_OPENINGS).toHaveLength(6);
    const sorted = [...ROTUNDA_OPENINGS].map((a) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).sort((a, b) => a - b);
    sorted.forEach((a, i) => {
      const next = i === 5 ? (sorted[0] as number) + 2 * Math.PI : (sorted[i + 1] as number);
      expect(next - a).toBeCloseTo(Math.PI / 3, 9);
    });
    const spaces = [LOBBY, ...HALLS];
    for (const a of spaces) {
      for (const b of spaces) {
        if (a === b) continue;
        for (const [u, v] of [[a.uMin, a.halfWidth], [a.uMax, a.halfWidth], [a.uMax, -a.halfWidth], [a.uMin, -a.halfWidth]] as const) {
          expect(insideHall(b, hallToWorld(a, u, v)), `${a.id} corner in ${b.id}`).toBe(false);
        }
      }
    }
  });

  it("gives every hall a distinct floor pattern, and the lobby and rotunda their own", () => {
    const patterns = [LOBBY.floorPattern, ROTUNDA.floorPattern, ...HALLS.map((h) => h.floorPattern)];
    expect(new Set(patterns).size).toBe(patterns.length);
  });

  it("has two staircases that climb to the mezzanine, inside the balcony ring and clear of the doorways", () => {
    expect(STAIRCASES).toHaveLength(2);
    for (const s of STAIRCASES) {
      expect(s.rise).toBe(MEZZANINE.height);
      for (const end of [s.from, s.to]) {
        const r = Math.hypot(end.x, end.z);
        expect(r - s.width / 2).toBeGreaterThan(MEZZANINE.railingRadius);
        expect(r + s.width / 2).toBeLessThan(ROTUNDA.radius);
        const a = Math.atan2(end.z, end.x);
        for (const door of ROTUNDA_OPENINGS) {
          const d = Math.abs(Math.atan2(Math.sin(a - door), Math.cos(a - door)));
          expect(d * ROTUNDA.radius).toBeGreaterThan(DOOR.width / 2 + s.width / 2);
        }
      }
      // A walkable gradient: 5 m over the run, no steeper than 35 degrees.
      const run = Math.hypot(s.to.x - s.from.x, s.to.z - s.from.z);
      expect(Math.atan2(s.rise, run)).toBeLessThan((35 * Math.PI) / 180);
    }
  });

  it("starts the visitor in the lobby facing the rotunda", () => {
    expect(insideHall(LOBBY, { x: VISITOR_START.x, z: VISITOR_START.z })).toBe(true);
    expect(VISITOR_START.y).toBe(CAMERA.eyeHeight);
    // A camera with rotation.y = yaw looks along (-sin yaw, -cos yaw): toward the origin.
    const look = { x: -Math.sin(VISITOR_START.yaw), z: -Math.cos(VISITOR_START.yaw) };
    expect(look.x * -VISITOR_START.x + look.z * -VISITOR_START.z).toBeGreaterThan(0);
  });
});
