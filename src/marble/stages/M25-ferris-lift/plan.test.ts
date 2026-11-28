import { describe, expect, it } from "vitest";
import { arcLineArc } from "./plan";
import type { PlanPose } from "./plan";

const deg = (d: number): number => (d * Math.PI) / 180;

describe("arc-line-arc plans", () => {
  const poses: [PlanPose, PlanPose][] = [
    [{ x: 0, z: 0, heading: 0 }, { x: 0.7, z: 0.9, heading: deg(35) }],
    [{ x: 0.9, z: -3, heading: deg(35) }, { x: 1.4, z: -2, heading: 0 }],
    [{ x: 0, z: 0, heading: deg(200) }, { x: -1, z: 0.5, heading: deg(-60) }],
  ];

  it("starts and ends on the given poses with the given headings", () => {
    for (const [from, to] of poses) {
      const path = arcLineArc(from, to, 0.35, 0.03);
      const first = path[0];
      const last = path[path.length - 1];
      expect(first?.x).toBeCloseTo(from.x, 9);
      expect(first?.z).toBeCloseTo(from.z, 9);
      expect(last?.x).toBeCloseTo(to.x, 6);
      expect(last?.z).toBeCloseTo(to.z, 6);
      const turn = Math.atan2(Math.sin((last?.heading ?? 0) - to.heading), Math.cos((last?.heading ?? 0) - to.heading));
      expect(Math.abs(turn)).toBeLessThan(1e-6);
    }
  });

  it("never turns faster than the radius allows, and samples at the step", () => {
    for (const [from, to] of poses) {
      const path = arcLineArc(from, to, 0.35, 0.03);
      for (const p of path) expect(Math.abs(p.curvature)).toBeLessThanOrEqual(1 / 0.35 + 1e-9);
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1];
        const b = path[i];
        if (a !== undefined && b !== undefined) expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThanOrEqual(0.03 + 1e-9);
      }
    }
  });
});
