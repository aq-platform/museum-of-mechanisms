import { describe, expect, it } from "vitest";
import { HALLS, LOBBY, MEZZANINE, PLINTHS, ROTUNDA, STAIRCASES, VISITOR_START, hallToWorld } from "../layout";
import { Visitor } from "./visitor";
import { BODY, DOOR_ANGLES, STAIR_PLANS, getWorld, insideBuilding, stairCoords } from "./world";

const world = getWorld();
const SPACES = [LOBBY, ...HALLS];

/** Walks a fresh visitor from (x, z) in one direction for `seconds`, and returns it. */
function walk(from: { x: number; z: number }, heading: number, seconds: number): Visitor {
  const v = new Visitor();
  v.enterAt({ x: from.x, z: from.z, eyeY: BODY.eyeHeight, yaw: heading, pitch: 0 });
  v.update(1, { forward: 0, strafe: 0 });
  for (let t = 0; t < seconds; t += 1 / 60) v.update(1 / 60, { forward: 1, strafe: 0 });
  return v;
}

describe("the building collision world", () => {
  it("never lets the visitor leave the building, whichever way they walk from the lobby", () => {
    for (let k = 0; k < 72; k++) {
      const heading = (k * 5 * Math.PI) / 180;
      const v = walk(VISITOR_START, heading, 40);
      expect(insideBuilding(v.pose.x, v.pose.z), `heading ${k * 5}`).toBe(true);
      expect(world.blocked(v.pose.x, v.pose.z, v.pose.y, BODY.radius - 0.01), `heading ${k * 5}`).toBe(false);
      expect(v.pose.y).toBe(0);
    }
  });

  it("stops the visitor at every wall: from inside each space, walking outward never crosses the boundary", () => {
    for (const h of SPACES) {
      for (let k = 0; k < 36; k++) {
        const start = hallToWorld(h, (h.uMin + h.uMax) / 2, 0);
        const v = walk(start, (k * 10 * Math.PI) / 180, 60);
        expect(insideBuilding(v.pose.x, v.pose.z), `${h.id} heading ${k * 10}`).toBe(true);
      }
    }
  });

  it("does not let the visitor into any plinth, from eight directions", () => {
    for (const p of PLINTHS) {
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const from = { x: p.x + 5 * Math.cos(a), z: p.z + 5 * Math.sin(a) };
        if (!insideBuilding(from.x, from.z, 0.5) || PLINTHS.some((q) => q !== p && Math.hypot(q.x - from.x, q.z - from.z) < 2.5)) continue;
        const v = walk(from, Math.atan2(-(p.x - from.x), -(p.z - from.z)), 8);
        // The visitor is stopped by the plinth footprint: they stay at least their radius from the plinth top's edge.
        const c = Math.cos(p.yaw);
        const s = Math.sin(p.yaw);
        const u = Math.abs((v.pose.x - p.x) * c + (v.pose.z - p.z) * s);
        const w = Math.abs(-(v.pose.x - p.x) * s + (v.pose.z - p.z) * c);
        const edgeU = Math.max(p.plinth.depth, p.sizeLimit.assembled.depth) / 2;
        const edgeW = Math.max(p.plinth.width, p.sizeLimit.assembled.width) / 2;
        expect(u > edgeU - 1e-6 || w > edgeW - 1e-6, `${p.id} from ${k * 45} deg`).toBe(true);
        expect(world.blocked(v.pose.x, v.pose.z, 0, BODY.radius - 0.01), `${p.id} from ${k * 45} deg`).toBe(false);
      }
    }
  });

  it("keeps the visitor out of the reserved marble machine volume", () => {
    const v = walk({ x: 11, z: 0 }, Math.PI / 2, 10);
    expect(Math.hypot(v.pose.x, v.pose.z)).toBeGreaterThanOrEqual(5);
  });

  it("goes up the stairs and ends on the mezzanine", () => {
    for (const s of STAIRCASES) {
      const plan = STAIR_PLANS.find((p) => p.stair === s);
      expect(plan).toBeDefined();
      const heading = Math.atan2(-(s.to.x - s.from.x), -(s.to.z - s.from.z));
      const v = new Visitor();
      v.enterAt({ x: s.from.x - (s.to.x - s.from.x) * 0.15, z: s.from.z - (s.to.z - s.from.z) * 0.15, eyeY: BODY.eyeHeight, yaw: heading });
      for (let t = 0; t < 6; t += 1 / 60) v.update(1 / 60, { forward: 1, strafe: 0 });
      expect(v.pose.y, s.id).toBeCloseTo(MEZZANINE.height, 5);
      expect(v.grounded).toBe(true);
    }
  });

  it("does not let the visitor fall off the mezzanine: railings, wall, lintels and stairwells hold them in", () => {
    for (let k = 0; k < 72; k++) {
      const heading = (k * 5 * Math.PI) / 180;
      const a = (k * 5 * Math.PI) / 180;
      const r = MEZZANINE.railingRadius + 1.2;
      const v = new Visitor();
      v.enterAt({ x: r * Math.cos(a), z: r * Math.sin(a), eyeY: MEZZANINE.height + BODY.eyeHeight, yaw: heading });
      for (let t = 0; t < 20; t += 1 / 60) v.update(1 / 60, { forward: 1, strafe: 0 });
      const rr = Math.hypot(v.pose.x, v.pose.z);
      if (v.pose.y < MEZZANINE.height - 1e-6) {
        // The only way down is a staircase.
        expect(STAIR_PLANS.some((p) => { const c = stairCoords(p, v.pose.x, v.pose.z); return c.t >= -0.1 && Math.abs(c.lateral) < 1; }), `heading ${k * 5} ended at ${rr}`).toBe(true);
      }
      expect(rr).toBeGreaterThan(MEZZANINE.railingRadius);
      expect(rr).toBeLessThanOrEqual(ROTUNDA.radius);
    }
  });

  it("walks the whole way round the mezzanine on both sides of the stairs", () => {
    const visited = new Set<number>();
    const v = new Visitor();
    const r = 14.85;
    v.enterAt({ x: r, z: 0.1, eyeY: MEZZANINE.height + BODY.eyeHeight, yaw: 0 });
    v.update(1);
    for (let i = 0; i < 24; i++) {
      const a = (i * 15 * Math.PI) / 180;
      expect(v.walkTo({ x: r * Math.cos(a), z: r * Math.sin(a), y: MEZZANINE.height }), `to ${i * 15}`).toBe(true);
      for (let t = 0; t < 60 && v.walking; t += 1 / 30) v.update(1 / 30);
      expect(v.pose.y).toBeCloseTo(MEZZANINE.height, 5);
      expect(Math.hypot(v.pose.x - r * Math.cos(a), v.pose.z - r * Math.sin(a))).toBeLessThan(0.3);
      visited.add(i);
    }
    expect(visited.size).toBe(24);
  });

  it("settles a visitor dropped from mid-air onto the floor below, wherever they start", () => {
    const poses: Array<{ x: number; z: number; eye: number; floor: number }> = [
      { x: 0, z: 9, eye: 9, floor: 0 },
      { x: 16, z: 0, eye: 12, floor: MEZZANINE.height },
      { x: -16, z: 0.5, eye: 6.7, floor: MEZZANINE.height },
      { x: 14.5, z: 0, eye: 6.9, floor: MEZZANINE.height },
      { x: 14.5, z: 0, eye: 5.4, floor: 0 },
      { x: 30, z: 40, eye: 4, floor: 0 },
      { x: PLINTHS[0]?.x ?? 0, z: PLINTHS[0]?.z ?? 0, eye: 4, floor: 0 },
      { x: 0, z: 0, eye: 14, floor: 0 },
      { x: 120, z: -80, eye: 3, floor: 0 },
    ];
    for (const p of poses) {
      const v = new Visitor();
      v.enterAt({ x: p.x, z: p.z, eyeY: p.eye, yaw: 1 });
      for (let t = 0; t < 6; t += 1 / 60) v.update(1 / 60);
      expect(v.grounded, JSON.stringify(p)).toBe(true);
      expect(v.pose.y, JSON.stringify(p)).toBeCloseTo(p.floor, 5);
      expect(insideBuilding(v.pose.x, v.pose.z)).toBe(true);
      expect(world.blocked(v.pose.x, v.pose.z, v.pose.y, BODY.radius - 0.01)).toBe(false);
    }
  });

  it("has a doorway in the rotunda wall for the lobby and each hall", () => {
    expect(DOOR_ANGLES).toHaveLength(6);
    for (const a of DOOR_ANGLES) {
      const v = walk({ x: 9 * Math.cos(a), z: 9 * Math.sin(a) }, Math.atan2(-Math.cos(a), -Math.sin(a)), 8);
      expect(Math.hypot(v.pose.x, v.pose.z), `door ${a}`).toBeGreaterThan(ROTUNDA.radius);
    }
  });
});
