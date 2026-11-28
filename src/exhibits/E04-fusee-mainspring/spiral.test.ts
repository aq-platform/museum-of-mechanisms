import { describe, expect, it } from "vitest";
import { createSpiralGeometry, SPIRAL_SAMPLES, shapeSpiral } from "./spiral";
import type { SpiralShape } from "./spiral";

const SHAPE: SpiralShape = { inner: 0.012, outer: 0.074, width: 0.08, thickness: 0.003, turns: 7, tightness: 1.6 };

describe("mainspring strip", () => {
  it("has every triangle wound to face the way its normals point", () => {
    const geometry = createSpiralGeometry();
    shapeSpiral(geometry, SHAPE);
    const p = geometry.getAttribute("position");
    const n = geometry.getAttribute("normal");
    const index = geometry.getIndex();
    expect(index).not.toBeNull();
    let checked = 0;
    for (let k = 0; k < (index?.count ?? 0); k += 3) {
      const [a, b, c] = [index!.getX(k), index!.getX(k + 1), index!.getX(k + 2)];
      const e1 = [p.getX(b) - p.getX(a), p.getY(b) - p.getY(a), p.getZ(b) - p.getZ(a)];
      const e2 = [p.getX(c) - p.getX(a), p.getY(c) - p.getY(a), p.getZ(c) - p.getZ(a)];
      const cross = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      const dot = cross[0]! * n.getX(a) + cross[1]! * n.getY(a) + cross[2]! * n.getZ(a);
      expect(dot).toBeGreaterThan(0);
      checked++;
    }
    expect(checked).toBe((SPIRAL_SAMPLES - 1) * 6);
  });

  it("runs from the arbor to the barrel wall and packs the coils inward as it is wound", () => {
    const geometry = createSpiralGeometry();
    const radiusAt = (i: number): number => {
      const p = geometry.getAttribute("position");
      return Math.hypot(p.getX(i * 6 + 1), p.getY(i * 6 + 1));
    };
    shapeSpiral(geometry, { ...SHAPE, tightness: 1 });
    expect(radiusAt(0)).toBeCloseTo(SHAPE.inner, 6);
    expect(radiusAt(SPIRAL_SAMPLES - 1)).toBeCloseTo(SHAPE.outer - SHAPE.thickness, 6);
    const relaxedMid = radiusAt(SPIRAL_SAMPLES >> 1);
    shapeSpiral(geometry, { ...SHAPE, tightness: 2.2 });
    expect(radiusAt(SPIRAL_SAMPLES - 1)).toBeCloseTo(SHAPE.outer - SHAPE.thickness, 6);
    expect(radiusAt(SPIRAL_SAMPLES >> 1)).toBeLessThan(relaxedMid);
  });
});
