import { describe, expect, it } from "vitest";
import { APEX_RADIUS, K_DEFAULT, SPEED_DEFAULT, WALL_TOLERANCE, createModel } from "./model";
import type { WankelModel } from "./model";

const TAU = 2 * Math.PI;
const DT = 1 / 120;
const num = (v: unknown): number => v as number;
const list = (v: unknown): number[] => v as number[];

const SETTINGS = [
  { name: "default", speed: SPEED_DEFAULT, ratio: K_DEFAULT },
  { name: "fast with a slim eccentric", speed: 40, ratio: 8 },
  { name: "slow with a fat eccentric", speed: 2, ratio: 5 },
];

/** Steps the model for `seconds` of simulated time and calls `each` with the metrics after every step. */
function run(model: WankelModel, seconds: number, each: (m: Record<string, unknown>, step: number) => void): void {
  const steps = Math.round(seconds * 120);
  for (let i = 0; i < steps; i++) {
    model.step(DT);
    each(model.metrics, i);
  }
}

describe("E28 Wankel rotary engine", () => {
  for (const setting of SETTINGS) {
    describe(`at ${setting.name} settings (${setting.speed} rad/s, R/e ${setting.ratio})`, () => {
      const model = createModel();
      model.shaftSpeed = setting.speed;
      model.radiusRatio = setting.ratio;
      const eccentricity = APEX_RADIUS / setting.ratio;
      let worst = 0;
      let ratioWorst = 0;
      let criterionAlways = true;
      const strokeProblems: string[] = [];
      let last: Record<string, unknown> = model.metrics;
      let lastVolumes = list(last.chamberVolumes);
      let lastStrokes = list(last.strokes);
      let steps = 0;
      const since = [0, 0, 0];
      let smallest = Infinity;
      let largest = 0;
      const ignitions: number[] = [];

      run(model, 60, (m) => {
        steps++;
        worst = Math.max(worst, num(m.apexDeviationFraction));
        if (num(m.shaftTurns) > 1) ratioWorst = Math.max(ratioWorst, Math.abs(num(m.rotorToShaftRatio) - 1 / 3));
        criterionAlways = criterionAlways && model.criterion.met;
        // Intake (0) and power (2) expand a chamber and compression (1) and exhaust (3) shrink it. A stroke must change where the
        // volume turns round, so away from a change (two steps) the measured trend has to agree with the stroke.
        const volumes = list(m.chamberVolumes);
        const strokes = list(m.strokes);
        for (let k = 0; k < 3; k++) {
          const stroke = strokes[k] as number;
          smallest = Math.min(smallest, volumes[k] as number);
          largest = Math.max(largest, volumes[k] as number);
          if (stroke === 2 && lastStrokes[k] === 1) ignitions.push(volumes[k] as number);
          since[k] = stroke === lastStrokes[k] ? (since[k] as number) + 1 : 0;
          const rising = (volumes[k] as number) > (lastVolumes[k] as number);
          if ((since[k] as number) > 2 && rising !== (stroke === 0 || stroke === 2) && strokeProblems.length < 5) {
            strokeProblems.push(`step ${steps} chamber ${k}: stroke ${stroke}, volume ${rising ? "rising" : "falling"}`);
          }
        }
        lastVolumes = volumes;
        lastStrokes = strokes;
        last = m;
      });

      it("steps 60 simulated seconds", () => {
        expect(steps).toBe(7200);
        expect(num(last.shaftTurns)).toBeCloseTo((setting.speed * 60) / TAU, 6);
      });

      it("turns the rotor at one third of the shaft speed", () => {
        expect(num(last.rotorToShaftRatio)).toBeCloseTo(1 / 3, 9);
        expect(num(last.rotorSpeed)).toBeCloseTo(setting.speed / 3, 9);
        expect(ratioWorst).toBeLessThan(1e-9);
      });

      it("keeps all three apexes on the housing wall within 0.5% of the rotor radius", () => {
        expect(num(last.apexRadius)).toBe(APEX_RADIUS);
        expect(num(last.eccentricity)).toBeCloseTo(eccentricity, 12);
        expect(worst).toBeLessThanOrEqual(WALL_TOLERANCE);
        expect(num(last.apexDeviationMaxFraction)).toBeLessThanOrEqual(WALL_TOLERANCE);
        expect(list(last.apexDeviations)).toHaveLength(3);
        expect(model.criterion.met).toBe(true);
        expect(criterionAlways).toBe(true);
      });

      it("changes chamber volume with strokes that follow the geometry, and fires once per power stroke", () => {
        expect(strokeProblems).toEqual([]);
        // Every spark fires with its chamber near its smallest, and the chambers do swell well beyond that.
        expect(ignitions.length).toBeGreaterThan(0);
        for (const v of ignitions) expect(v).toBeLessThan(smallest * 1.1);
        expect(largest).toBeGreaterThan(smallest * 2);
        // Three chambers each fire once per three shaft turns: one spark per shaft turn.
        expect(Math.abs(num(last.sparkCount) - num(last.shaftTurns))).toBeLessThanOrEqual(1);
      });
    });
  }

  it("has a smallest chamber of about a quarter of the largest, as the geometry gives", () => {
    const model = createModel();
    let lo = Infinity;
    let hi = 0;
    run(model, 12, (m) => {
      for (const v of list(m.chamberVolumes)) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    });
    expect(hi / lo).toBeGreaterThan(3.5);
    expect(hi / lo).toBeLessThan(5);
  });

  it("returns to its start on reset", () => {
    const model = createModel();
    const start = JSON.stringify(model.metrics);
    model.shaftSpeed = 30;
    model.radiusRatio = 7;
    run(model, 3, () => undefined);
    model.reset();
    expect(JSON.stringify(model.metrics)).toBe(start);
    expect(model.shaftSpeed).toBe(SPEED_DEFAULT);
    expect(model.radiusRatio).toBe(K_DEFAULT);
  });
});
