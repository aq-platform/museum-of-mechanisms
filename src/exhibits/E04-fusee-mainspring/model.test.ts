import { describe, expect, it } from "vitest";
import { RngStream } from "../../core/rng";
import { meshCollisions } from "../../lib/parts";
import { angleAtChainArc, BARREL_RADIUS, chainArcAt, chainLengthTotal, createModel, FUSEE_END_ANGLE, OUTPUT_TOLERANCE, plainDrumTorque, TRAIN_RATE_MAX, TRAIN_RATE_MIN } from "./model";
import type { FuseeModel } from "./model";

const DT = 1 / 120;
const num = (m: FuseeModel, key: string): number => m.metrics[key] as number;
const make = (): FuseeModel => createModel(new RngStream("E04-test", 1));

interface RunStats {
  /** Worst departure of the measured output torque from its design value, taken from the metrics at every step. */
  worstOutput: number;
  /** The same for the torque a plain drum would give at the same spring state. */
  worstPlain: number;
  /** Lowest and highest spring turns seen, and the worst chain-length mismatch. */
  minTurns: number;
  maxTurns: number;
  worstChain: number;
  runDowns: number;
  windings: number;
}

function run(m: FuseeModel, seconds: number): RunStats {
  const stats: RunStats = { worstOutput: 0, worstPlain: 0, minTurns: Infinity, maxTurns: -Infinity, worstChain: 0, runDowns: 0, windings: 0 };
  let wasRunDown = false;
  let wasWinding = false;
  for (let i = 0; i < Math.round(seconds * 120); i++) {
    m.step(DT);
    const metrics = m.metrics;
    const design = num(m, "designTorque");
    if (!metrics.winding && !metrics.runDown) {
      stats.worstOutput = Math.max(stats.worstOutput, Math.abs(num(m, "outputTorque") / design - 1));
      stats.worstPlain = Math.max(stats.worstPlain, Math.abs(num(m, "plainTorque") / design - 1));
    }
    stats.minTurns = Math.min(stats.minTurns, num(m, "springTurns"));
    stats.maxTurns = Math.max(stats.maxTurns, num(m, "springTurns"));
    stats.worstChain = Math.max(stats.worstChain, num(m, "chainBalanceError"));
    if (metrics.runDown && !wasRunDown) stats.runDowns++;
    if (metrics.winding && !wasWinding) stats.windings++;
    wasRunDown = metrics.runDown as boolean;
    wasWinding = metrics.winding as boolean;
  }
  return stats;
}

describe("E04 fusee and mainspring", () => {
  it("keeps the torque within 5 % through a full run-down at the default setting while a plain drum sags", () => {
    const m = make();
    const stats = run(m, 99);
    // 8 fusee turns at 0.5 rad/s take about 100 s: this stops just short of the end, with the spring nearly spent.
    expect(stats.maxTurns).toBeCloseTo(6, 2);
    expect(stats.minTurns).toBeLessThan(2.1);
    expect(stats.worstOutput).toBeLessThan(OUTPUT_TOLERANCE);
    expect(stats.worstPlain).toBeGreaterThan(0.5);
    expect(stats.worstChain).toBeLessThan(0.001);
    expect(m.criterion.met).toBe(true);
    expect(num(m, "maxTorqueDeviation")).toBeLessThan(OUTPUT_TOLERANCE);
  });

  it("runs down, winds back and runs down again at the fastest train speed", () => {
    const m = make();
    m.trainRate = TRAIN_RATE_MAX;
    const stats = run(m, 120);
    expect(stats.runDowns).toBeGreaterThanOrEqual(2);
    expect(stats.windings).toBeGreaterThanOrEqual(2);
    expect(stats.maxTurns).toBeCloseTo(6, 2);
    expect(stats.worstOutput).toBeLessThan(OUTPUT_TOLERANCE);
    expect(stats.worstChain).toBeLessThan(0.001);
    expect(num(m, "runs")).toBeGreaterThanOrEqual(2);
    expect(num(m, "lastRunDeviation")).toBeLessThan(OUTPUT_TOLERANCE);
    expect(m.criterion.met).toBe(true);
  });

  it("holds still when run down with winding left to the visitor, then winds the chain back onto the cone on request", () => {
    const m = make();
    m.trainRate = TRAIN_RATE_MIN + 0.8;
    m.autoWind = false;
    const first = run(m, 90);
    expect(m.runDown).toBe(true);
    expect(first.worstOutput).toBeLessThan(OUTPUT_TOLERANCE);
    expect(num(m, "chainOnCone")).toBeCloseTo(0, 6);
    expect(num(m, "chainOnBarrel")).toBeCloseTo(chainLengthTotal(true), 6);
    const frozen = JSON.stringify(m.metrics);
    run(m, 5);
    expect(JSON.stringify(m.metrics)).toBe(frozen);
    m.wind();
    expect(m.metrics.winding).toBe(true);
    // 50 rad of winding at 10 rad/s, then the clock runs again for a moment.
    run(m, 5.3);
    expect(m.metrics.winding).toBe(false);
    expect(m.metrics.runDown).toBe(false);
    expect(num(m, "chainOnCone")).toBeGreaterThan(0.95 * chainLengthTotal(true));
    expect(num(m, "springTurns")).toBeGreaterThan(5.5);
  });

  it("with the cone removed the torque sags with the spring and the criterion is not met", () => {
    const m = make();
    m.setFusee(false);
    const stats = run(m, 60);
    expect(m.metrics.fusee).toBe(false);
    expect(stats.worstOutput).toBeGreaterThan(0.2);
    expect(num(m, "outputTorque")).toBeCloseTo(plainDrumTorque(num(m, "springTurns")), 9);
    expect(num(m, "maxTorqueDeviation")).toBeGreaterThan(OUTPUT_TOLERANCE);
    expect(m.criterion.met).toBe(false);
    expect(stats.worstChain).toBeLessThan(0.001);
  });

  it("measures chain on the barrel and on the cone from the two sides of the kinematics", () => {
    const m = make();
    run(m, 20);
    expect(num(m, "chainOnBarrel") + num(m, "chainOnCone")).toBeCloseTo(chainLengthTotal(true), 6);
    expect(num(m, "chainOnBarrel")).toBeCloseTo(num(m, "barrelAngle") * BARREL_RADIUS, 9);
    expect(num(m, "chainRadius")).toBeGreaterThan(0.03);
  });

  it("inverts the chain length that has left the cone", () => {
    for (const fusee of [true, false]) {
      for (let k = 0; k <= 20; k++) {
        const angle = (FUSEE_END_ANGLE * k) / 20;
        expect(angleAtChainArc(chainArcAt(angle, fusee), fusee)).toBeCloseTo(angle, 6);
      }
    }
  });

  it("resets the state and every control", () => {
    const m = make();
    m.setFusee(false);
    m.trainRate = TRAIN_RATE_MAX;
    m.autoWind = false;
    run(m, 30);
    m.reset();
    expect(m.fusee).toBe(true);
    expect(m.trainRate).toBe(0.5);
    expect(m.autoWind).toBe(true);
    expect(num(m, "springTurns")).toBe(6);
    expect(num(m, "runs")).toBe(0);
  });

  it("drives the going train through a great wheel and pinion whose teeth never overlap", () => {
    expect(meshCollisions({ teeth: 60, module: 0.003 }, { teeth: 15, module: 0.003 })).toEqual([]);
  });
});
