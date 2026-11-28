// @vitest-environment node
import { describe, expect, it } from "vitest";
import { RngStream } from "../../core/rng";
import { meshCollisions } from "../../lib/parts/involute";
import { COUNTER_DRIVEN_TEETH, ENGAGE_TOLERANCE, GEARS, IDLER_TEETH, INPUT_TEETH, MODULE, OVERREV_SPEED, POSITIONS, RATIO_TOLERANCE, createModel, idlerPosition } from "./model";
import type { GearboxModel, Position } from "./model";

const DT = 1 / 120;

/** Output over input speed worked out here from the tooth counts, independently of the model. */
const EXPECTED: Record<string, number> = {
  "1": (INPUT_TEETH / COUNTER_DRIVEN_TEETH) * (18 / 42),
  "2": (INPUT_TEETH / COUNTER_DRIVEN_TEETH) * (25 / 35),
  "3": (INPUT_TEETH / COUNTER_DRIVEN_TEETH) * (31 / 29),
  "4": (INPUT_TEETH / COUNTER_DRIVEN_TEETH) * (36 / 24),
  "5": (INPUT_TEETH / COUNTER_DRIVEN_TEETH) * (39 / 21),
  R: -(INPUT_TEETH / COUNTER_DRIVEN_TEETH) * (20 / 18) * (18 / 40),
};

interface Setting {
  name: string;
  engineSpeed: number | null;
  /** [seconds from the start, shifter position] */
  shifts: readonly (readonly [number, Position])[];
}

const SETTINGS: readonly Setting[] = [
  {
    name: "default engine speed, up through the gears and back",
    engineSpeed: null,
    shifts: [[4, "2"], [9, "3"], [14, "4"], [19, "5"], [26, "4"], [31, "3"], [36, "2"], [41, "1"], [46, "N"], [56, "R"], [64, "1"]],
  },
  {
    name: "full engine speed, skipping gears",
    engineSpeed: 30,
    shifts: [[3, "3"], [9, "5"], [16, "N"], [18, "2"], [24, "4"], [30, "1"], [38, "N"], [58, "R"], [66, "2"]],
  },
  {
    name: "idling engine speed, shifting quickly",
    engineSpeed: 4,
    shifts: [[2, "2"], [5, "3"], [8, "4"], [11, "5"], [14, "3"], [17, "N"], [19, "1"], [22, "5"], [28, "2"], [34, "N"], [50, "R"], [58, "4"], [64, "1"]],
  },
];

describe("E15 five-speed manual gearbox", () => {
  for (const setting of SETTINGS) {
    it(`output ratio matches the engaged pair and synchros match speeds: ${setting.name}`, () => {
      const m = createModel(new RngStream("E15", 11));
      if (setting.engineSpeed !== null) m.engineSpeed = setting.engineSpeed;
      const visited = new Set<string>();
      let next = 0;
      let inEngaged = 0;
      let engagedGear = "";
      let angleIn0 = 0;
      let angleOut0 = 0;
      let engagedSteps = 0;
      let lastSlip = Infinity;
      let lastPhase = m.phase;
      let engagementsSeen = 0;
      const seconds = 72;
      for (let i = 0; i < seconds * 120; i++) {
        const t = i * DT;
        const shift = setting.shifts[next];
        if (shift !== undefined && t >= shift[0]) {
          m.selected = shift[1];
          next++;
        }
        m.step(DT);
        const metrics = m.metrics;

        if (m.phase === "synchronising") {
          // The cone only ever brings the two speeds closer together.
          expect(metrics.syncSlip as number).toBeLessThanOrEqual(lastSlip + 1e-9);
          lastSlip = metrics.syncSlip as number;
        } else {
          lastSlip = Infinity;
        }
        // The dog teeth never slide in while the speeds differ.
        if (lastPhase === "synchronising" && m.phase === "engaging") expect(metrics.lastEngageSlip as number).toBeLessThanOrEqual(ENGAGE_TOLERANCE);
        if (m.phase === "engaging" || (m.phase === "engaged" && lastPhase !== "engaged")) expect(metrics.lastEngageSlip as number).toBeLessThanOrEqual(ENGAGE_TOLERANCE);
        lastPhase = m.phase;

        if (m.phase === "engaged" && m.gear !== null) {
          const id = m.gear.id;
          visited.add(id);
          const expected = EXPECTED[id] as number;
          if ((metrics.inputSpeed as number) > 1e-6) {
            expect(Math.abs((metrics.outputSpeed as number) / (metrics.inputSpeed as number) - expected)).toBeLessThan(RATIO_TOLERANCE);
            expect(metrics.engagedGear).toBe(id === "R" ? -1 : Number(id));
            expect(metrics.expectedRatio as number).toBeCloseTo(expected, 12);
          }
          // Over a whole stretch in one gear, the shaft angles agree too.
          if (engagedGear !== id) {
            engagedGear = id;
            angleIn0 = m.inputAngle;
            angleOut0 = m.outputAngle;
            engagedSteps = 0;
          }
          engagedSteps++;
          if (engagedSteps > 120 && (m.inputAngle - angleIn0) > 1) {
            expect((m.outputAngle - angleOut0) / (m.inputAngle - angleIn0)).toBeCloseTo(expected, 6);
          }
          inEngaged++;
        } else {
          engagedGear = "";
        }
        engagementsSeen = metrics.engagements as number;
        expect(m.criterion.met, m.criterion.detail).toBe(true);
      }
      expect(inEngaged).toBeGreaterThan(120 * 20);
      // Every forward gear and reverse were reached through the shifter.
      for (const id of ["1", "2", "3", "4", "5", "R"]) expect(visited.has(id), `gear ${id} reached`).toBe(true);
      expect(engagementsSeen).toBeGreaterThanOrEqual(5);
      expect(m.metrics.maxEngageSlip as number).toBeLessThanOrEqual(ENGAGE_TOLERANCE);
    });
  }

  it("matches speeds that start far apart before the dogs slide in", () => {
    const m = createModel(new RngStream("E15", 2));
    m.engineSpeed = 20;
    for (let i = 0; i < 12 * 120; i++) m.step(DT);
    m.selected = "2";
    let sawSync = false;
    for (let i = 0; i < 6 * 120; i++) {
      m.step(DT);
      if (m.phase === "synchronising") {
        sawSync = true;
        expect(m.sleeves[0]).toBeCloseTo(0.5, 9);
      }
    }
    expect(sawSync).toBe(true);
    expect(m.metrics.syncStartSlip as number).toBeGreaterThan(1);
    expect(m.metrics.lastSyncTime as number).toBeGreaterThan(0.1);
    expect(m.phase).toBe("engaged");
    expect(m.sleeves[0]).toBe(1);
  });

  it("holds reverse back until the output has stopped and refuses a gear that would over-rev", () => {
    const m = createModel(new RngStream("E15", 5));
    m.engineSpeed = 30;
    m.selected = "5";
    for (let i = 0; i < 8 * 120; i++) m.step(DT);
    expect(m.gear?.id).toBe("5");
    m.selected = "R";
    let blockedSeen = false;
    let reverseEngagedAtSpeed = Infinity;
    for (let i = 0; i < 40 * 120; i++) {
      m.step(DT);
      if (m.blocked) blockedSeen = true;
      if (m.phase === "approaching") reverseEngagedAtSpeed = Math.abs(m.metrics.outputSpeed as number);
    }
    expect(blockedSeen).toBe(true);
    expect(reverseEngagedAtSpeed).toBe(0);
    expect(m.gear?.id).toBe("R");
    expect(m.metrics.outputSpeed as number).toBeLessThan(0);

    const n = createModel(new RngStream("E15", 6));
    n.engineSpeed = 30;
    n.selected = "5";
    for (let i = 0; i < 8 * 120; i++) n.step(DT);
    n.selected = "1";
    for (let i = 0; i < 2 * 120; i++) {
      n.step(DT);
      if (n.phase === "approaching") expect(n.metrics.inputSpeed as number).toBeLessThanOrEqual(OVERREV_SPEED);
    }
    expect(n.gear?.id).not.toBe("1");
    for (let i = 0; i < 12 * 120; i++) n.step(DT);
    expect(n.gear?.id).toBe("1");
    expect(n.metrics.maxEngageSlip as number).toBeLessThanOrEqual(ENGAGE_TOLERANCE);
  });

  it("changes to a different gear by releasing the old one first", () => {
    const m = createModel(new RngStream("E15", 3));
    m.selected = "2";
    const seen: string[] = [];
    for (let i = 0; i < 6 * 120; i++) {
      m.step(DT);
      if (seen[seen.length - 1] !== m.phase) seen.push(m.phase);
    }
    expect(seen).toEqual(["releasing", "neutral", "approaching", "synchronising", "engaging", "engaged"]);
  });

  it("uses tooth sets that mesh without overlapping at 360 angles", () => {
    const tooth = (teeth: number): { teeth: number; module: number } => ({ teeth, module: MODULE });
    expect(meshCollisions(tooth(INPUT_TEETH), tooth(COUNTER_DRIVEN_TEETH), 360)).toEqual([]);
    for (const g of GEARS) {
      if (g.id === "R") {
        expect(meshCollisions(tooth(g.counterTeeth), tooth(IDLER_TEETH), 360)).toEqual([]);
        expect(meshCollisions(tooth(IDLER_TEETH), tooth(g.mainTeeth), 360)).toEqual([]);
      } else {
        expect(meshCollisions(tooth(g.counterTeeth), tooth(g.mainTeeth), 360), `gear ${g.id}`).toEqual([]);
      }
      expect(g.counterTeeth + g.mainTeeth).toBe(60);
    }
    const p = idlerPosition();
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(((20 + IDLER_TEETH) * MODULE) / 2, 12);
  });

  it("lists every shifter position and gives the engaged ratios in the metrics", () => {
    const m = createModel(new RngStream("E15", 1));
    expect(POSITIONS).toEqual(["N", "1", "2", "3", "4", "5", "R"]);
    const ratios = m.metrics.gearRatios as number[];
    expect(ratios).toHaveLength(6);
    GEARS.forEach((g, i) => expect(ratios[i]).toBeCloseTo(EXPECTED[g.id] as number, 12));
  });

  it("reset restores the start state and controls", () => {
    const rng = new RngStream("E15", 9);
    const m: GearboxModel = createModel(rng);
    const start = JSON.stringify(m.metrics);
    m.engineSpeed = 25;
    m.selected = "4";
    for (let i = 0; i < 900; i++) m.step(DT);
    rng.reset();
    m.reset();
    expect(m.engineSpeed).toBe(12);
    expect(m.selected).toBe("1");
    expect(JSON.stringify(m.metrics)).toBe(start);
    expect(m.phase).toBe("engaged");
  });
});
