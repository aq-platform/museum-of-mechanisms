import { describe, expect, it } from "vitest";
import { RngStream } from "../../core/rng";
import { gearOutline, polygonsOverlap, transformPolygon } from "../../lib/parts/index";
import { createModel, DEFAULT_TEETH, distanceBetween, MODULE, SPEED_MAX, SPEED_MIN, TEETH_MAX, TEETH_MIN } from "./model";
import type { GearId, SpurTrainModel } from "./model";

const DT = 1 / 120;
const num = (m: SpurTrainModel, key: string): number => m.metrics[key] as number;
const make = (): SpurTrainModel => createModel(new RngStream("E09-test", 1));

interface Setting {
  readonly name: string;
  readonly teeth: Readonly<Record<GearId, number>>;
  readonly speed: number;
}

const SETTINGS: readonly Setting[] = [
  { name: "default", teeth: DEFAULT_TEETH, speed: 2 },
  { name: "speed-up train", teeth: { a: TEETH_MAX, b: TEETH_MIN, c: 33, d: 15 }, speed: SPEED_MAX },
  { name: "equal gears", teeth: { a: 17, b: 17, c: 25, d: 25 }, speed: SPEED_MIN },
];

/** Both meshes' tooth outlines, placed from the model's own gear angles, must never overlap. */
function overlapping(m: SpurTrainModel): boolean {
  const t = m.teeth;
  const at = (teeth: number, angle: number, x: number): ReturnType<typeof transformPolygon> =>
    transformPolygon(gearOutline({ teeth, module: MODULE }), angle, x, 0);
  const a = at(t.a, m.angles.a, 0);
  const b = at(t.b, m.angles.b, distanceBetween(t.a, t.b));
  const c = at(t.c, m.angles.c, 0);
  const d = at(t.d, m.angles.d, distanceBetween(t.c, t.d));
  return polygonsOverlap(a, b) || polygonsOverlap(c, d);
}

describe("E09 spur gear train", () => {
  for (const s of SETTINGS) {
    it(`keeps the speed ratio at the inverse tooth ratio and the teeth apart: ${s.name}`, () => {
      const m = make();
      for (const g of ["a", "b", "c", "d"] as const) m.setTeeth(g, s.teeth[g]);
      m.inputSpeed = s.speed;
      const steps = 65 * 120;
      let sampled = 0;
      let overlappingAngles = 0;
      const inputStart = num(m, "inputAngle");
      for (let i = 0; i < steps; i++) {
        m.step(DT);
        if (i % 20 === 0) {
          sampled++;
          if (overlapping(m)) overlappingAngles++;
        }
        // Measured every step, from the speeds in the metrics (not from the model's own error figure).
        const ratio = num(m, "outputSpeed") / num(m, "inputSpeed");
        const inverse = (s.teeth.a / s.teeth.b) * (s.teeth.c / s.teeth.d);
        expect(Math.abs(ratio - inverse) / inverse).toBeLessThan(1e-6);
      }
      expect(sampled).toBeGreaterThan(300);
      expect(overlappingAngles).toBe(0);
      expect(num(m, "inputAngle") - inputStart).toBeCloseTo(s.speed * 65, 6);
      expect(num(m, "speedRatio")).toBeCloseTo((s.teeth.a / s.teeth.b) * (s.teeth.c / s.teeth.d), 6);
      expect(num(m, "middleSpeed") / num(m, "inputSpeed")).toBeCloseTo(-s.teeth.a / s.teeth.b, 6);
      expect(num(m, "toothOverlaps")).toBe(0);
      expect(num(m, "maxRatioError")).toBeLessThan(1e-6);
      // The two pitch circles at a mesh move at the same speed.
      expect(num(m, "pitchLineSpeed")).toBeCloseTo((s.speed * s.teeth.a * MODULE) / 2, 9);
      expect(m.criterion.met).toBe(true);
    });
  }

  it("spaces the shafts by half the sum of the tooth counts times the module", () => {
    const m = make();
    m.setTeeth("a", 24);
    m.setTeeth("b", 31);
    expect(num(m, "centreDistanceAB")).toBeCloseTo(((24 + 31) * MODULE) / 2, 12);
  });

  it("clamps tooth counts to the range", () => {
    const m = make();
    m.setTeeth("a", 3);
    m.setTeeth("b", 400);
    expect(m.teeth.a).toBe(TEETH_MIN);
    expect(m.teeth.b).toBe(TEETH_MAX);
  });

  it("resets the tooth counts, the speed and the state", () => {
    const rng = new RngStream("E09-test", 1);
    const m = createModel(rng);
    const start = JSON.stringify(m.metrics);
    m.setTeeth("a", 31);
    m.inputSpeed = 7;
    for (let i = 0; i < 500; i++) m.step(DT);
    rng.reset();
    m.reset();
    expect(JSON.stringify(m.metrics)).toBe(start);
    expect(m.inputSpeed).toBe(2);
  });
});
