// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { installFakeCanvas } from "../../../tests/exhibits/check";
import { NullBackend } from "../../audio/null-backend";
import type { AudioEvent } from "../../audio/null-backend";
import { createRuntime } from "../../core/runtime";
import { centerDistance, meshCollisions } from "../../lib/parts/involute";
import * as ui from "../../strings/ui";
import * as strings from "../../strings/E35";
import { ExhibitHost } from "../host";
import { exhibit } from "./index";
import { CRANK_MAX, CRANK_MIN, MIN_SPEED_VARIATION, OFFSET_MAX, OFFSET_MIN, createModel } from "./model";
import type { AntikytheraModel } from "./model";
import { gearAngles, trainLayout } from "./train";

const DT = 1 / 120;
const TAU = 2 * Math.PI;
const run = (m: AntikytheraModel, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(DT);
};
const num = (m: AntikytheraModel, key: string): number => m.metrics[key] as number;

describe("E35 Antikythera model (criterion: Metonic 235 months in 19 years, Saros 223 months, lunar speed variation)", () => {
  const settings: readonly { name: string; crank: number; pinOffset: number }[] = [
    { name: "the default setting", crank: createModel().crankOmega, pinOffset: createModel().pinOffset },
    { name: "the slowest crank and the least pin offset", crank: CRANK_MIN, pinOffset: OFFSET_MIN },
    { name: "the fastest crank and the most pin offset", crank: CRANK_MAX, pinOffset: OFFSET_MAX },
  ];
  for (const s of settings) {
    it(`meets the criterion after 60 s at ${s.name}`, () => {
      const m = createModel();
      m.crankOmega = s.crank;
      m.pinOffset = s.pinOffset;
      run(m, 60);
      expect(num(m, "months")).toBeGreaterThan(5);
      // Months counted on the Metonic and Saros dials come from the gears, not from a constant.
      expect(num(m, "monthsPerMetonicCycle")).toBeCloseTo(235, 6);
      expect(num(m, "monthsPerSarosCycle")).toBeCloseTo(223, 6);
      expect(num(m, "metonicMonths")).toBeCloseTo(num(m, "months"), 6);
      expect(num(m, "sarosMonths")).toBeCloseTo(num(m, "months"), 6);
      expect(num(m, "moonSpeedVariation")).toBeGreaterThanOrEqual(MIN_SPEED_VARIATION);
      expect(m.criterion.met).toBe(true);
    });
  }

  it("shows 235 months for one Metonic dial cycle of 19 years, and the Sun returns each year", () => {
    const m = createModel();
    // 19 years of the year wheel: its angle is the Sun's.
    while (num(m, "years") < 19) m.step(DT);
    expect(num(m, "years")).toBeCloseTo(19, 1);
    expect(num(m, "metonicTurns")).toBeCloseTo(5, 1);
    expect(num(m, "months")).toBeCloseTo(235, 0);
    expect(num(m, "metonicCycles")).toBe(1);
    // The pointers have come back to where they started, to within one step.
    const wrapped = (a: number): number => Math.min(a, TAU - a);
    expect(wrapped(num(m, "sunAngle"))).toBeLessThan(0.1);
    expect(wrapped(num(m, "metonicAngle"))).toBeLessThan(0.1);
  });

  it("shows 223 months on the Saros dial in four turns of its pointer", () => {
    const m = createModel();
    while (num(m, "months") < 223) m.step(DT);
    expect(num(m, "sarosTurns")).toBeCloseTo(4, 1);
    expect(num(m, "sarosCycles")).toBe(1);
  });

  it("makes the Moon's speed vary by the pin and slot geometry: fast at perigee, slow at apogee", () => {
    const m = createModel();
    const e = m.pinOffset;
    const speeds: number[] = [];
    for (let i = 0; i < 20 * 120; i++) {
      m.step(DT);
      speeds.push(num(m, "moonOmega") / num(m, "moonOmegaMean"));
    }
    // The geometry gives 1/(1 − e) and 1/(1 + e) at the extremes, reduced a little by the apsides turning.
    expect(Math.max(...speeds)).toBeGreaterThan(1 + e * 0.9);
    expect(Math.min(...speeds)).toBeLessThan(1 - e * 0.85);
    // The pointer's speed is the derivative of its angle.
    const before = m.moonAngle;
    const rate = num(m, "moonOmega");
    m.step(1e-3);
    expect((m.moonAngle - before) / 1e-3).toBeCloseTo(rate, -1);
    // With the correction the pointer swings both ways of the mean Moon, never far.
    expect(Math.abs(num(m, "moonAnomaly"))).toBeLessThan(2.2 * e);
  });

  it("lights the Moon's disc by the angle between the Moon and Sun pointers", () => {
    const m = createModel();
    expect(m.lit).toBeCloseTo(0, 9);
    let fullSeen = false;
    let newSeen = false;
    for (let i = 0; i < 40 * 120; i++) {
      m.step(DT);
      if (m.lit > 0.99) fullSeen = true;
      if (m.lit < 0.01 && num(m, "months") > 1) newSeen = true;
      expect(m.lit).toBeCloseTo((1 - Math.cos(m.moonAngle - m.sunAngle)) / 2, 12);
    }
    expect(fullSeen && newSeen).toBe(true);
  });

  it("turns the pointers the same way as the Sun and brings the Moon pointer to the arm of the slot", () => {
    const m = createModel();
    run(m, 5);
    expect(m.sunAngle).toBeGreaterThan(0);
    expect(m.moonAngle).toBeGreaterThan(m.sunAngle);
    expect(m.metonicAngle).toBeGreaterThan(0);
    expect(m.sarosAngle).toBeGreaterThan(0);
    // The slotted arm carries the Moon pointer: same angle, up to whole turns.
    expect(Math.sin(m.slotAngle - m.moonAngle)).toBeCloseTo(0, 9);
    expect(Math.cos(m.slotAngle - m.moonAngle)).toBeCloseTo(1, 9);
  });

  it("advances the Sun by the crank gear ratio 48/223 per crank turn", () => {
    const m = createModel();
    run(m, 3);
    const before = m.sunAngle;
    m.crankOmega = CRANK_MIN;
    run(m, 1);
    expect(m.sunAngle - before).toBeCloseTo((CRANK_MIN * 48) / 223, 6);
  });

  it("reset returns the pointers, the speed and the pin offset", () => {
    const m = createModel();
    m.crankOmega = CRANK_MAX;
    m.pinOffset = OFFSET_MAX;
    run(m, 10);
    m.reset();
    expect(m.crankOmega).toBe(createModel().crankOmega);
    expect(m.pinOffset).toBe(createModel().pinOffset);
    expect(m.metrics).toEqual(createModel().metrics);
  });
});

describe("E35 gear train", () => {
  const layout = trainLayout();
  const spec = (id: string): { teeth: number; module: number } => {
    const g = layout.gears.find((x) => x.id === id);
    if (g === undefined) throw new Error(`no gear ${id}`);
    return { teeth: g.teeth, module: g.module };
  };

  it("places every meshing pair at its centre distance, and no pair's teeth overlap at 360 angles", () => {
    expect(layout.meshes.length).toBe(11);
    for (const link of layout.meshes) {
      const a = spec(link.driver);
      const b = spec(link.driven);
      expect(link.distance).toBeCloseTo(centerDistance(a, b), 9);
      expect(meshCollisions(a, b, 360)).toEqual([]);
    }
  });

  it("keeps gears that share a layer to meshing neighbours", () => {
    for (const a of layout.gears) {
      for (const b of layout.gears) {
        if (a.id >= b.id || a.layer !== b.layer) continue;
        const linked = layout.meshes.some((l) => (l.driver === a.id && l.driven === b.id) || (l.driver === b.id && l.driven === a.id));
        const apart = Math.hypot(a.x - b.x, a.y - b.y);
        if (!linked && a.arbor !== b.arbor) {
          const rA = (a.teeth * a.module) / 2 + a.module;
          const rB = (b.teeth * b.module) / 2 + b.module;
          expect(apart, `${a.id} and ${b.id}`).toBeGreaterThan(rA + rB);
        }
      }
    }
  });

  it("turns the gears at the rates the model assumes", () => {
    const m = createModel();
    m.step(DT);
    const angle0 = gearAngles(layout, m.crankAngle);
    const before = { sun: m.sunAngle, pin: m.pinAngle, metonic: m.metonicAngle, saros: m.sarosAngle, apse: m.apseAngle };
    run(m, 0.5);
    const angle1 = gearAngles(layout, m.crankAngle);
    const turned = (id: string): number => (angle1[id] ?? NaN) - (angle0[id] ?? NaN);
    expect(turned("b1")).toBeCloseTo(m.sunAngle - before.sun, 9);
    expect(turned("k1")).toBeCloseTo(m.pinAngle - before.pin, 9);
    expect(turned("m3")).toBeCloseTo(m.metonicAngle - before.metonic, 9);
    expect(turned("s2")).toBeCloseTo(m.sarosAngle - before.saros, 9);
    expect(turned("p4")).toBeCloseTo(m.apseAngle - before.apse, 9);
  });
});

beforeAll(installFakeCanvas);

describe("E35 sound on the null audio backend (R07)", () => {
  function play(playing: boolean): AudioEvent[] {
    const backend = new NullBackend();
    const rt = createRuntime({
      search: "",
      stringModules: { "../../src/strings/ui.ts": ui, "../../src/strings/E35.ts": strings },
      uiRoot: document.createElement("div"),
      audioBackend: backend,
    });
    const host = new ExhibitHost(rt, exhibit);
    rt.audio.setListener({ x: host.plinth.x, y: 1.5, z: host.plinth.z });
    host.setPlaying(playing);
    for (let i = 0; i < 5 * 60; i++) {
      rt.sim.run(1 / 60);
      rt.sim.sync(() => true);
    }
    return backend.events;
  }

  it("clicks, chimes at each new month, and is silent when paused", () => {
    const events = play(true).filter((e): e is Extract<AudioEvent, { type: "impulse" }> => e.type === "impulse");
    expect(events.some((e) => e.voice.preset === "tick")).toBe(true);
    expect(events.some((e) => e.voice.preset === "chime")).toBe(true);
    expect(play(false).filter((e) => e.type === "impulse")).toEqual([]);
  });
});
