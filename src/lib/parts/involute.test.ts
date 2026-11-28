import { describe, expect, it } from "vitest";
import { centerDistance, gearDimensions, gearOutline, internalMeshedAngle, meshCollisions, meshedAngle, speedRatio } from "./involute";
import type { GearSpec } from "./involute";
import { polygonsOverlap, transformPolygon } from "./polygon";
import type { Vec2 } from "./polygon";

const g = (teeth: number, extra: Partial<GearSpec> = {}): GearSpec => ({ teeth, module: 0.01, ...extra });

function area(o: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < o.length; i++) {
    const a = o[i] as Vec2;
    const b = o[(i + 1) % o.length] as Vec2;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

describe("gear dimensions", () => {
  it("follows the standard proportions", () => {
    const d = gearDimensions(g(20));
    expect(d.pitchRadius).toBeCloseTo(0.1, 12);
    expect(d.baseRadius).toBeCloseTo(0.1 * Math.cos(Math.PI / 9), 12);
    expect(d.tipRadius).toBeCloseTo(0.11, 12);
    expect(d.rootRadius).toBeCloseTo(0.0875, 12);
  });
  it("mirrors the radii for an internal gear", () => {
    const d = gearDimensions(g(40, { internal: true }));
    expect(d.tipRadius).toBeCloseTo(0.19, 12);
    expect(d.rootRadius).toBeCloseTo(0.2125, 12);
  });
  it("rejects bad specs", () => {
    expect(() => gearOutline(g(5))).toThrow(RangeError);
    expect(() => gearOutline(g(20.5))).toThrow(RangeError);
    expect(() => gearOutline({ teeth: 20, module: 0 })).toThrow(RangeError);
    expect(() => gearOutline(g(12, { internal: true }))).toThrow(RangeError);
  });
});

describe("gear outline", () => {
  it("keeps every vertex between the root and tip radii, and is counter-clockwise", () => {
    const spec = g(24);
    const d = gearDimensions(spec);
    const o = gearOutline(spec);
    for (const p of o) {
      const r = Math.hypot(p.x, p.y);
      expect(r).toBeGreaterThanOrEqual(d.rootRadius - 1e-9);
      expect(r).toBeLessThanOrEqual(d.tipRadius + 1e-9);
    }
    expect(area(o)).toBeGreaterThan(0);
  });
  it("has teeth repeating every 2π/teeth", () => {
    const o = gearOutline(g(18));
    const turned = transformPolygon(o, (2 * Math.PI) / 18);
    const per = o.length / 18;
    for (let i = 0; i < o.length; i++) {
      const q = turned[i] as Vec2;
      const p = o[(i + per) % o.length] as Vec2;
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(1e-9);
    }
  });
  it("makes the teeth thinner with more backlash", () => {
    expect(area(gearOutline(g(30, { backlash: 0.2 })))).toBeLessThan(area(gearOutline(g(30, { backlash: 0 }))));
  });
});

describe("meshing", () => {
  it("centre distance and ratio follow the tooth counts", () => {
    expect(centerDistance(g(20), g(30))).toBeCloseTo(0.25, 12);
    expect(speedRatio(g(20), g(30))).toBeCloseTo(-2 / 3, 12);
    expect(centerDistance(g(48, { internal: true }), g(18))).toBeCloseTo(0.15, 12);
    expect(speedRatio(g(48, { internal: true }), g(18))).toBeCloseTo(48 / 18, 12);
  });
  it("refuses to mesh different modules or pressure angles", () => {
    expect(() => centerDistance(g(20), { teeth: 20, module: 0.02 })).toThrow(RangeError);
    expect(() => centerDistance(g(20), g(20, { pressureAngle: 0.3 }))).toThrow(RangeError);
  });
  it("turns the driven gear by the inverse tooth ratio", () => {
    expect((meshedAngle(20, 30, 0.3) - meshedAngle(20, 30, 0)) / 0.3).toBeCloseTo(-20 / 30, 12);
    expect((internalMeshedAngle(48, 18, 0.3) - internalMeshedAngle(48, 18, 0)) / 0.3).toBeCloseTo(48 / 18, 12);
  });

  const pairs: [GearSpec, GearSpec][] = [
    [g(20), g(30)],
    [g(24), g(24)],
    [g(17), g(51)],
    [g(40), g(17)],
    [g(32), g(20, { backlash: 0.02 })],
  ];
  for (const [a, b] of pairs) {
    it(`no tooth overlap at 360 angles for ${a.teeth}:${b.teeth}`, () => {
      expect(meshCollisions(a, b, 360)).toEqual([]);
    });
  }

  it("no overlap for a pinion inside a ring gear", () => {
    expect(meshCollisions(g(48, { internal: true }), g(18), 360)).toEqual([]);
    expect(meshCollisions(g(36, { internal: true }), g(18), 360)).toEqual([]);
  });

  it("no overlap over one full tooth pitch sampled at 360 angles", () => {
    const a = g(20);
    const b = g(30);
    const oa = gearOutline(a);
    const ob = gearOutline(b);
    for (let k = 0; k < 360; k++) {
      const angle = ((2 * Math.PI) / 20) * (k / 360);
      const pa = transformPolygon(oa, angle);
      const pb = transformPolygon(ob, meshedAngle(20, 30, angle), centerDistance(a, b), 0);
      expect(polygonsOverlap(pa, pb)).toBe(false);
    }
  });

  it("the check can fail: a wrongly phased or too close gear overlaps", () => {
    const a = g(20);
    const oa = gearOutline(a);
    const angle = 0.1;
    const wrongPhase = transformPolygon(oa, meshedAngle(20, 20, angle) + Math.PI / 20, centerDistance(a, a), 0);
    expect(polygonsOverlap(transformPolygon(oa, angle), wrongPhase)).toBe(true);
    const tooClose = transformPolygon(oa, meshedAngle(20, 20, angle), centerDistance(a, a) * 0.95, 0);
    expect(polygonsOverlap(transformPolygon(oa, angle), tooClose)).toBe(true);
  });

  it("teeth actually engage: closing the centre distance by a tenth of a module makes contact", () => {
    const a = g(20);
    const b = g(30);
    const pa = transformPolygon(gearOutline(a), 0);
    const ob = gearOutline(b);
    const at = (d: number) => transformPolygon(ob, meshedAngle(20, 30, 0), d, 0);
    expect(polygonsOverlap(pa, at(centerDistance(a, b)))).toBe(false);
    expect(polygonsOverlap(pa, at(centerDistance(a, b) - 0.1 * a.module))).toBe(true);
  });
});
