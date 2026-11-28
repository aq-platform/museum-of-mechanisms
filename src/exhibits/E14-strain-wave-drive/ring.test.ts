import { describe, expect, it } from "vitest";
import type { BufferGeometry } from "three";
import { circularRadius, deflectionOf, FLEX_RADIUS, moduleOf, pitchPoint } from "./model";
import { createRing } from "./ring";
import type { RingSpec } from "./ring";

/** Volume enclosed by the triangles; positive when they face outwards. */
function volume(g: BufferGeometry): number {
  const p = g.getAttribute("position");
  const index = g.getIndex();
  if (index === null) throw new Error("indexed geometry expected");
  let v = 0;
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [p.getX(a), p.getY(a), p.getZ(a), p.getX(b), p.getY(b), p.getZ(b), p.getX(c), p.getY(c), p.getZ(c)];
    v += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return v;
}

const specs = (n: number): { flex: RingSpec; circular: RingSpec } => {
  const m = moduleOf(n);
  const shared = { height: 0.1, rootHalf: 0.3, tipHalf: 0.15 };
  return {
    flex: { ...shared, teeth: n, root: -0.9 * m, tip: 0.8 * m, plain: -1.8 * m, teethOutward: true },
    circular: { ...shared, teeth: n + 2, root: 0.9 * m, tip: -0.8 * m, plain: 2.4 * m, teethOutward: false },
  };
};

describe("E14 toothed rings", () => {
  it("builds solids that face outwards for teeth outward and teeth inward", () => {
    const n = 50;
    const s = specs(n);
    const flex = createRing(s.flex);
    flex.update((alpha, out) => pitchPoint(deflectionOf(n), alpha, 0.3, out), 0);
    const circular = createRing(s.circular);
    const rc = circularRadius(n);
    circular.update((alpha, out) => {
      out.x = rc * Math.cos(alpha);
      out.y = rc * Math.sin(alpha);
      out.nx = Math.cos(alpha);
      out.ny = Math.sin(alpha);
    }, 0);
    expect(volume(flex.geometry)).toBeGreaterThan(0);
    expect(volume(circular.geometry)).toBeGreaterThan(0);
  });

  it("puts the flex spline's pitch line on the circular spline's at the major axis and a deflection inside it at the minor axis", () => {
    const n = 60;
    const w0 = deflectionOf(n);
    const p = { x: 0, y: 0, nx: 0, ny: 0 };
    pitchPoint(w0, 0, 0, p);
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(circularRadius(n), 9);
    pitchPoint(w0, Math.PI / 2, 0, p);
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(2 * FLEX_RADIUS - circularRadius(n), 9);
    expect(p.nx * p.x + p.ny * p.y).toBeGreaterThan(0);
  });

  it("keeps the flex spline's pitch line the same length as the round one", () => {
    const n = 50;
    const w0 = deflectionOf(n);
    const p = { x: 0, y: 0, nx: 0, ny: 0 };
    const steps = 4000;
    let length = 0;
    let px = 0;
    let py = 0;
    for (let i = 0; i <= steps; i++) {
      pitchPoint(w0, (i / steps) * 2 * Math.PI, 0.7, p);
      if (i > 0) length += Math.hypot(p.x - px, p.y - py);
      px = p.x;
      py = p.y;
    }
    expect(Math.abs(length - 2 * Math.PI * FLEX_RADIUS) / (2 * Math.PI * FLEX_RADIUS)).toBeLessThan(0.002);
  });
});
