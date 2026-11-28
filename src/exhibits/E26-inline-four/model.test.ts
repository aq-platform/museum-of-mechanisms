import { describe, expect, it } from "vitest";
import {
  ADVANCE_DEFAULT,
  CAM_BASE_RADIUS,
  CYLINDERS,
  EXHAUST_CLOSES,
  EXHAUST_OPENS,
  FIRING_ORDER,
  INTAKE_CLOSES,
  INTAKE_OPENS,
  MAX_LIFT,
  SPEED_DEFAULT,
  camHeight,
  camOutline,
  createModel,
} from "./model";
import type { InlineFourModel } from "./model";

const TAU = 2 * Math.PI;
const DT = 1 / 120;
const num = (v: unknown): number => v as number;
const list = (v: unknown): number[] => v as number[];

/** The stroke a cylinder is in for a cycle angle, written out independently of the model: power, exhaust, intake, compression. */
const strokeAt = (phase: number): string => ["power", "exhaust", "intake", "compression"][Math.min(3, Math.floor(phase / Math.PI))] as string;

const SETTINGS = [
  { name: "default", speed: SPEED_DEFAULT, advance: ADVANCE_DEFAULT },
  { name: "fast and well advanced", speed: 60, advance: 0.7 },
  { name: "slow and nearly retarded", speed: 3, advance: 0.05 },
];

/** Steps the model for `seconds` of simulated time and calls `each` with the metrics after every step. */
function run(model: InlineFourModel, seconds: number, each: (m: Record<string, unknown>, step: number) => void): void {
  const steps = Math.round(seconds * 120);
  for (let i = 0; i < steps; i++) {
    model.step(DT);
    each(model.metrics, i);
  }
}

describe("E26 four-stroke inline-four", () => {
  for (const setting of SETTINGS) {
    describe(`at ${setting.name} settings (${setting.speed} rad/s, ${setting.advance} rad advance)`, () => {
      const model = createModel();
      model.crankSpeed = setting.speed;
      model.sparkAdvance = setting.advance;
      const sparks: { cylinder: number; phase: number; lift: number }[] = [];
      const previous = { drop: [] as number[], stroke: [] as string[] };
      let lastCount = 0;
      let steps = 0;
      let last: Record<string, unknown> = model.metrics;
      let criterionMet = true;
      const problems: string[] = [];
      const check = (ok: boolean, message: string): void => {
        if (!ok && problems.length < 10) problems.push(`step ${steps}: ${message}`);
      };

      run(model, 60, (m) => {
        steps++;
        last = m;
        criterionMet = criterionMet && model.criterion.met;
        // The camshaft turns at half the crank speed, at every instant.
        check(Math.abs(num(m["camSpeed"]) / num(m["crankSpeed"]) - 0.5) < 1e-12, "camshaft speed is not half crank speed");
        const phases = list(m["cylinderPhase"]);
        const strokes = [m["strokeCylinder1"], m["strokeCylinder2"], m["strokeCylinder3"], m["strokeCylinder4"]] as string[];
        const drops = list(m["pistonDrop"]);
        const intake = list(m["intakeValveLift"]);
        const exhaust = list(m["exhaustValveLift"]);
        const inWindow = (p: number, lo: number, hi: number): boolean => p >= lo && p <= hi;
        for (let c = 0; c < CYLINDERS; c++) {
          const p = phases[c] as number;
          check(strokes[c] === strokeAt(p), `cylinder ${c + 1} labelled ${strokes[c]} at ${p}`);
          // Intake and exhaust valves are open only inside their event angles, and open through all of them.
          if ((intake[c] as number) > 1e-9) check(inWindow(p, INTAKE_OPENS - 1e-6, INTAKE_CLOSES + 1e-6), `intake valve ${c + 1} open at ${p}`);
          if (inWindow(p, INTAKE_OPENS + 1e-3, INTAKE_CLOSES - 1e-3)) check((intake[c] as number) > 0, `intake valve ${c + 1} shut at ${p}`);
          if ((exhaust[c] as number) > 1e-9) check(inWindow(p, EXHAUST_OPENS - 1e-6, EXHAUST_CLOSES + 1e-6), `exhaust valve ${c + 1} open at ${p}`);
          if (inWindow(p, EXHAUST_OPENS + 1e-3, EXHAUST_CLOSES - 1e-3)) check((exhaust[c] as number) > 0, `exhaust valve ${c + 1} shut at ${p}`);
          // Both valves are shut for the whole of compression after intake closes and for the power stroke before exhaust opens.
          if (inWindow(p, INTAKE_CLOSES + 1e-3, 4 * Math.PI) || inWindow(p, 0, EXHAUST_OPENS - 1e-3)) {
            check(intake[c] === 0 && exhaust[c] === 0, `a valve of cylinder ${c + 1} is open at ${p}`);
          }
          // The piston goes down on power and intake, up on exhaust and compression.
          const before = previous.drop[c];
          if (before !== undefined && previous.stroke[c] === strokes[c]) {
            const down = strokes[c] === "power" || strokes[c] === "intake";
            check(Math.sign((drops[c] as number) - before) === (down ? 1 : -1), `piston ${c + 1} moves the wrong way in ${strokes[c]}`);
          }
        }
        previous.drop = drops;
        previous.stroke = strokes;
        // Each stroke is in exactly one cylinder at a time.
        check(new Set(strokes).size === 4, `strokes ${strokes.join()} are not all different`);
        // Cylinders 1 and 4 move together, as do 2 and 3.
        check(Math.abs((drops[0] as number) - (drops[3] as number)) < 1e-12 && Math.abs((drops[1] as number) - (drops[2] as number)) < 1e-12, "pistons 1 and 4, or 2 and 3, are not together");
        // A new spark: it fires in compression, before top dead centre by the set advance, with both valves shut.
        const count = num(m["sparkCount"]);
        if (count !== lastCount) {
          check(count === lastCount + 1, "two sparks in one step");
          lastCount = count;
          const cylinder = num(m["lastSparkCylinder"]);
          const phase = num(m["lastSparkPhase"]);
          check(strokeAt(phase) === "compression", `spark in the ${strokeAt(phase)} stroke`);
          check(Math.abs(phase - (2 * TAU - setting.advance)) < 1e-6, `spark at cycle angle ${phase}`);
          sparks.push({ cylinder, phase, lift: num(m["lastSparkValveLift"]) });
        }
      });

      it("ran for 60 simulated seconds at 120 Hz", () => {
        expect(steps).toBe(7200);
      });

      it("keeps every stroke, valve, piston and spark consistent at every step", () => {
        expect(problems).toEqual([]);
      });

      it("turns the camshaft at half crank speed over the whole run", () => {
        expect(num(last["crankTurns"])).toBeCloseTo((setting.speed * 60) / TAU, 6);
        expect(num(last["camTurns"]) / num(last["crankTurns"])).toBeCloseTo(0.5, 12);
        expect(num(last["camToCrankRatio"])).toBeCloseTo(0.5, 12);
        const apart = (((num(last["camAngle"]) - num(last["crankAngle"]) / 2) % TAU) + TAU) % TAU;
        expect(Math.min(apart, TAU - apart)).toBeLessThan(1e-6);
      });

      it("fires each plug once every two crank turns, with both valves shut", () => {
        expect(Math.abs(sparks.length - 2 * num(last["crankTurns"]))).toBeLessThanOrEqual(2);
        const perCylinder = list(last["sparkCounts"]);
        expect(Math.max(...perCylinder) - Math.min(...perCylinder)).toBeLessThanOrEqual(1);
        for (const s of sparks) expect(s.lift).toBe(0);
      });

      it("fires in the order 1-3-4-2", () => {
        for (let i = 1; i < sparks.length; i++) {
          const before = FIRING_ORDER.indexOf((sparks[i - 1] as { cylinder: number }).cylinder);
          expect((sparks[i] as { cylinder: number }).cylinder).toBe(FIRING_ORDER[(before + 1) % 4]);
        }
        const recent = list(last["firingOrder"]);
        expect(recent).toHaveLength(4);
        const at = FIRING_ORDER.indexOf(recent[0] as number);
        expect(recent).toEqual([0, 1, 2, 3].map((i) => FIRING_ORDER[(at + i) % 4]));
      });

      it("counts no timing, spark or firing-order faults, and the criterion holds throughout", () => {
        expect(last["timingFaults"]).toBe(0);
        expect(last["sparkFaults"]).toBe(0);
        expect(last["orderFaults"]).toBe(0);
        expect(criterionMet).toBe(true);
      });
    });
  }

  it("moves the spark when the advance changes while it runs", () => {
    const model = createModel();
    run(model, 5, () => undefined);
    model.sparkAdvance = 0.4;
    const phases: number[] = [];
    let seen = num(model.metrics["sparkCount"]);
    run(model, 10, (m) => {
      if (num(m["sparkCount"]) !== seen) {
        seen = num(m["sparkCount"]);
        phases.push(num(m["lastSparkPhase"]));
      }
    });
    expect(phases.length).toBeGreaterThan(10);
    for (const p of phases) expect(p).toBeCloseTo(2 * TAU - 0.4, 6);
    expect(model.criterion.met).toBe(true);
  });

  it("returns to the start on reset, controls included", () => {
    const model = createModel();
    const start = JSON.stringify(model.metrics);
    model.crankSpeed = 40;
    model.sparkAdvance = 0.1;
    run(model, 3, () => undefined);
    model.reset();
    expect(JSON.stringify(model.metrics)).toBe(start);
    expect(model.crankSpeed).toBe(SPEED_DEFAULT);
    expect(model.sparkAdvance).toBe(ADVANCE_DEFAULT);
  });

  it("draws a lobe outline whose flat-follower height is the valve lift", () => {
    const outline = camOutline(720);
    for (let i = 0; i < 360; i++) {
      const gamma = (i / 360) * TAU;
      // The height of the outline in the direction of the follower is its support function.
      const support = Math.max(...outline.map(([x, y]) => x * Math.sin(gamma) + y * Math.cos(gamma)));
      expect(support).toBeCloseTo(camHeight(gamma), 3);
    }
    expect(camHeight(0) - CAM_BASE_RADIUS).toBeCloseTo(MAX_LIFT, 12);
  });
});
