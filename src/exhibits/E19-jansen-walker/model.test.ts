import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { CRANK_SPEED_DEFAULT, HOLY, JOINT, JOINTS_PER_LEG, LEG_COUNT, PIVOT, SCALE, SLIP_LIMIT, TRACK_HALF, createModel } from "./model";
import type { WalkerModel } from "./model";

const STEP = 1 / 120;
const SECONDS = 60;

function fresh(): WalkerModel {
  return createModel(new Rng(1).stream("E19"));
}

const num = (m: WalkerModel, key: string): number => m.metrics[key] as number;

const SETTINGS: { name: string; speed: number; gait: "alternating" | "wave"; turn: boolean }[] = [
  { name: "default", speed: CRANK_SPEED_DEFAULT, gait: "alternating", turn: false },
  { name: "slow wave gait", speed: 0.6, gait: "wave", turn: false },
  { name: "fast, turned round", speed: 4, gait: "alternating", turn: true },
];

function joint(m: WalkerModel, leg: number, which: number): [number, number] {
  const at = (leg * JOINTS_PER_LEG + which) * 2;
  return [m.joints[at] as number, m.joints[at + 1] as number];
}

const dist = (p: [number, number], q: [number, number]): number => Math.hypot(p[0] - q[0], p[1] - q[1]);

describe("E19 Jansen walker model", () => {
  for (const setting of SETTINGS) {
    it(`for ${setting.name}: stance feet slip under 2% of body speed over ${SECONDS} simulated seconds`, () => {
      const m = fresh();
      m.crankSpeed = setting.speed;
      m.gait = setting.gait;
      if (setting.turn) m.turnAround();
      const pivot: [number, number] = [PIVOT.x, PIVOT.y];
      const links: [number, number, number][] = [];
      let positionBefore = num(m, "bodyPosition");
      let footBefore = Array.from({ length: LEG_COUNT }, (_, leg) => joint(m, leg, JOINT.foot)[0]);
      let worstWorldSlip = 0;
      let worstLink = 0;
      let minFeet = LEG_COUNT;
      let minPosition = Infinity;
      let maxPosition = -Infinity;
      for (let i = 0; i < SECONDS * 120; i++) {
        m.step(STEP);
        const position = num(m, "bodyPosition");
        const speed = num(m, "bodySpeed");
        const feet = Array.from({ length: LEG_COUNT }, (_, leg) => joint(m, leg, JOINT.foot)[0]);
        // The ground speed of every stance foot, from where the body and the foot are now and a step ago.
        for (let leg = 0; leg < LEG_COUNT; leg++) {
          if (m.stance[leg] !== 1) continue;
          const ground = (position - positionBefore + (feet[leg] as number) - (footBefore[leg] as number)) / STEP;
          worstWorldSlip = Math.max(worstWorldSlip, Math.abs(ground) / speed);
        }
        positionBefore = position;
        footBefore = feet;
        minFeet = Math.min(minFeet, num(m, "stanceFeet"));
        minPosition = Math.min(minPosition, position);
        maxPosition = Math.max(maxPosition, position);
        if (i % 11 === 0) {
          // The links keep Jansen's lengths in every leg.
          const leg = i % LEG_COUNT;
          const [m0, p1, p2, p3, p4, foot] = [JOINT.crank, JOINT.p1, JOINT.p2, JOINT.p3, JOINT.p4, JOINT.foot].map((w) => joint(m, leg, w)) as [number, number][];
          links.push([dist(pivot, p1!), HOLY.b * SCALE, 0], [dist(m0!, p1!), HOLY.k * SCALE, 0], [dist(pivot, p2!), HOLY.c * SCALE, 0], [dist(m0!, p2!), HOLY.j * SCALE, 0]);
          links.push([dist(p1!, p3!), HOLY.d * SCALE, 0], [dist(p2!, p3!), HOLY.e * SCALE, 0], [dist(p1!, p4!), HOLY.g * SCALE, 0], [dist(p3!, p4!), HOLY.i * SCALE, 0]);
          links.push([dist(p1!, foot!), HOLY.h * SCALE, 0], [dist(p4!, foot!), HOLY.f * SCALE, 0]);
        }
      }
      for (const [actual, wanted] of links) worstLink = Math.max(worstLink, Math.abs(actual - wanted));
      expect(worstLink).toBeLessThan(1e-9);
      expect(worstWorldSlip).toBeLessThan(SLIP_LIMIT);
      expect(num(m, "peakStanceSlip")).toBeLessThan(SLIP_LIMIT);
      expect(num(m, "stanceSlipPercent")).toBeLessThan(SLIP_LIMIT * 100);
      expect(minFeet).toBeGreaterThanOrEqual(2);
      // It really walks: the body covers distance at the speed the crank gives it, and turns at the ends of the track.
      expect(num(m, "distance")).toBeGreaterThan(0.2 * setting.speed * SECONDS);
      expect(num(m, "bodySpeed")).toBeGreaterThan(0.1 * setting.speed);
      expect(maxPosition).toBeLessThanOrEqual(TRACK_HALF + 0.05);
      expect(minPosition).toBeGreaterThanOrEqual(-TRACK_HALF - 0.05);
      expect(m.criterion.met).toBe(true);
    });
  }

  it("walks faster when the crank turns faster, in proportion", () => {
    const speeds = [1, 2, 4].map((speed) => {
      const m = fresh();
      m.crankSpeed = speed;
      for (let i = 0; i < 10 * 120; i++) m.step(STEP);
      return num(m, "bodySpeed");
    });
    expect(speeds[1]! / speeds[0]!).toBeCloseTo(2, 1);
    expect(speeds[2]! / speeds[0]!).toBeCloseTo(4, 1);
  });

  it("puts down feet as it walks and reports twelve legs", () => {
    const m = fresh();
    for (let i = 0; i < 20 * 120; i++) m.step(STEP);
    expect(num(m, "legCount")).toBe(12);
    expect(num(m, "footfalls")).toBeGreaterThan(40);
  });

  it("reset returns to the start, controls included", () => {
    const m = fresh();
    const start = JSON.stringify(m.metrics);
    m.crankSpeed = 3;
    m.gait = "wave";
    for (let i = 0; i < 600; i++) m.step(STEP);
    m.reset();
    expect(JSON.stringify(m.metrics)).toBe(start);
    expect(m.crankSpeed).toBe(CRANK_SPEED_DEFAULT);
  });
});
