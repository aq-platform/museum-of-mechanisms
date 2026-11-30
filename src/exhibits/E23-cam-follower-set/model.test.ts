import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { BASE_RADIUS, CAM_IDS, createModel, DIAGRAM_BINS, DWELL_STROKE, HEART_STROKE, LIFT_TOLERANCE, SNAIL_STROKE } from "./model";
import type { CamId, CamSetModel } from "./model";

const TAU = 2 * Math.PI;

function fresh(): CamSetModel {
  return createModel(new Rng(1).stream("E23"));
}

function run(m: CamSetModel, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(1 / 120);
}

const num = (m: CamSetModel, key: string): number => m.metrics[key] as number;

const SETTINGS: { name: string; speed: number; eccentricity: number }[] = [
  { name: "default", speed: 2, eccentricity: 0.03 },
  { name: "fast, large offset", speed: 6, eccentricity: 0.04 },
  { name: "slow, small offset", speed: 0.5, eccentricity: 0.01 },
];

describe("E23 cam and follower model", () => {
  for (const setting of SETTINGS) {
    it(`for ${setting.name}: every follower diagram matches its cam profile over 60 simulated seconds`, () => {
      const m = fresh();
      m.speed = setting.speed;
      m.setEccentricity(setting.eccentricity);
      const e = setting.eccentricity;
      const closed: Record<CamId, (a: number) => number> = {
        eccentric: (a) => e * Math.cos(a) + Math.sqrt((BASE_RADIUS + e) ** 2 - (e * Math.sin(a)) ** 2) - BASE_RADIUS,
        snail: (a) => (SNAIL_STROKE * a) / TAU,
        heart: (a) => HEART_STROKE * (1 - Math.abs(a - Math.PI) / Math.PI),
        dwell: (a) => {
          const u = (a - 0) / (TAU / 3);
          if (a < TAU / 3) return DWELL_STROKE * (u - Math.sin(TAU * u) / TAU);
          if (a < Math.PI) return DWELL_STROKE;
          if (a < (5 * Math.PI) / 3) {
            const v = (a - Math.PI) / ((2 * Math.PI) / 3);
            return DWELL_STROKE * (1 - (v - Math.sin(TAU * v) / TAU));
          }
          return 0;
        },
      };
      let worst = 0;
      for (let i = 0; i < 60 * 120 + 1; i++) {
        m.step(1 / 120);
        if (i % 5 === 0) {
          const angle = num(m, "camAngle");
          for (const id of CAM_IDS) worst = Math.max(worst, Math.abs(num(m, `${id}Lift`) - (closed[id](angle) as number)));
        }
      }
      expect(worst).toBeLessThan(LIFT_TOLERANCE);
      expect(num(m, "maxLiftError")).toBeLessThan(LIFT_TOLERANCE);
      expect(num(m, "diagramCoverage")).toBe(1);
      expect(num(m, "revolutions")).toBeGreaterThanOrEqual(Math.floor((60 * setting.speed) / TAU) - 1);
      // Each measured stroke is the one its cam is designed to give.
      expect(num(m, "eccentricMeasuredStroke")).toBeCloseTo(2 * e, 4);
      expect(num(m, "snailMeasuredStroke")).toBeCloseTo(SNAIL_STROKE * (1 - 1 / DIAGRAM_BINS), 4);
      expect(num(m, "heartMeasuredStroke")).toBeCloseTo(HEART_STROKE, 4);
      expect(num(m, "dwellMeasuredStroke")).toBeCloseTo(DWELL_STROKE, 4);
      for (const id of CAM_IDS) {
        expect(num(m, `${id}Error`)).toBeLessThan(LIFT_TOLERANCE);
        expect(Math.abs(num(m, `${id}Lift`) - num(m, `${id}ProfileLift`))).toBeLessThan(LIFT_TOLERANCE);
      }
      expect(m.criterion.met).toBe(true);
    });
  }

  it("lets the follower of each cam show the motion its name promises", () => {
    const m = fresh();
    m.speed = 0.5;
    const lift = (id: CamId): number => num(m, `${id}Lift`);
    const heart: number[] = [];
    const snail: number[] = [];
    const dwell: number[] = [];
    for (let i = 0; i < 12 * 120; i++) {
      m.step(1 / 120);
      heart.push(lift("heart"));
      snail.push(lift("snail"));
      dwell.push(lift("dwell"));
    }
    // The snail's follower falls by nearly the whole stroke in one step; the heart's never moves faster than uniformly.
    const drop = Math.min(...snail.slice(1).map((v, i) => v - (snail[i] as number)));
    expect(-drop).toBeGreaterThan(0.9 * SNAIL_STROKE);
    const heartStep = Math.max(...heart.slice(1).map((v, i) => Math.abs(v - (heart[i] as number))));
    expect(heartStep).toBeLessThan((HEART_STROKE / Math.PI) * 0.5 * (1 / 120) * 1.01);
    // The dwell follower rests at both ends for a stretch of the turn.
    expect(dwell.filter((v) => v === 0).length).toBeGreaterThan(100);
    expect(dwell.filter((v) => v === DWELL_STROKE).length).toBeGreaterThan(100);
  });

  it("counts a beat for every landmark the followers pass", () => {
    const m = fresh();
    m.speed = 2;
    run(m, 30);
    const turns = Math.floor((30 * 2) / TAU);
    expect(m.cams[0]?.beats).toBeGreaterThanOrEqual(turns);
    expect(m.cams[3]?.beats).toBeGreaterThanOrEqual(2 * turns);
    expect(num(m, "snailDrops")).toBe(m.cams[1]?.beats);
  });

  it("rebuilds the eccentric cam and its diagram when the offset changes", () => {
    const m = fresh();
    run(m, 20);
    const revision = m.revision;
    m.setEccentricity(0.04);
    expect(m.revision).toBe(revision + 1);
    expect(num(m, "eccentricStroke")).toBeCloseTo(0.08, 12);
    expect(m.cams[0]?.filled).toBe(0);
    run(m, 20);
    expect(num(m, "eccentricMeasuredStroke")).toBeCloseTo(0.08, 4);
    expect(m.criterion.met).toBe(true);
  });

  it("returns to the start, controls included", () => {
    const rng = new Rng(1).stream("E23");
    const m = createModel(rng);
    const start = JSON.stringify(m.metrics);
    m.speed = 5;
    m.setEccentricity(0.01);
    run(m, 5);
    rng.reset(); // the framework rewinds the stream before it resets a model
    m.reset();
    expect(m.speed).toBe(2);
    expect(JSON.stringify(m.metrics)).toBe(start);
  });
});
