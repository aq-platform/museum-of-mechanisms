// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { installFakeCanvas } from "../../../tests/exhibits/check";
import { createRuntime } from "../../core/runtime";
import { NullBackend } from "../../audio/null-backend";
import type { AudioEvent } from "../../audio/null-backend";
import { ExhibitHost } from "../host";
import * as strings from "../../strings/E36";
import * as ui from "../../strings/ui";
import { CELLS, COLUMNS, CRANK_MAX, CRANK_MIN, ROWS, createModel } from "./model";
import { exhibit } from "./index";

type Model = ReturnType<typeof createModel>;
const DT = 1 / 120;
const run = (m: Model, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(DT);
};
const array = (m: Model, key: string): number[] => m.metrics[key] as number[];
const num = (m: Model, key: string): number => m.metrics[key] as number;

/** A pattern unlike the default and unlike any single row repeated. */
const edited = (r: number, c: number): boolean => (r * 3 + c * 5) % 7 < 3 || r === c;

function edit(m: Model): void {
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLUMNS; c++) m.setCell(r, c, edited(r, c));
}

describe("E36 Jacquard loom model (criterion: the woven cloth equals the edited pattern)", () => {
  const settings: [string, (m: Model) => void][] = [
    ["the default pattern at the default crank speed", () => undefined],
    ["the slowest crank and an edited pattern", (m) => {
      m.crankOmega = CRANK_MIN;
      edit(m);
    }],
    ["the fastest crank and a cleared pattern with one thread", (m) => {
      m.crankOmega = CRANK_MAX;
      m.clearPattern();
      m.setCell(4, 6, true);
    }],
  ];
  for (const [name, set] of settings) {
    it(`weaves the pattern as punched: ${name}`, () => {
      const m = createModel();
      set(m);
      run(m, 60);
      expect(num(m, "clothRows")).toBe(ROWS);
      expect(array(m, "cloth")).toEqual(array(m, "pattern"));
      expect(num(m, "mismatchedCells")).toBe(0);
      expect(m.criterion.met).toBe(true);
      // One row per crank turn: picks follow the kinematics.
      expect(num(m, "picks")).toBe(Math.floor((num(m, "angle") / (2 * Math.PI)) - 0.5) + 1);
      expect(num(m, "picksPerSecond")).toBeCloseTo(m.crankOmega / (2 * Math.PI), 9);
    });
  }

  it("generates each card from its row of the pattern", () => {
    const m = createModel();
    edit(m);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLUMNS; c++) expect(m.cards[r * COLUMNS + c] === 1).toBe(edited(r, c));
    }
    expect(num(m, "holesPunched")).toBe(array(m, "pattern").reduce((a, b) => a + b, 0));
  });

  it("lifts exactly the hooks whose needles found a hole while the griffe is up", () => {
    const m = createModel();
    run(m, 1);
    // Card 0 of the lozenge has holes in columns 3 and 4; stop with the griffe at the top of its stroke.
    let top = 0;
    for (let i = 0; i < 2 * 120; i++) {
      m.step(DT);
      if (m.cardIndex === 0) top = Math.max(top, m.griffeHeight);
    }
    expect(top).toBeGreaterThan(0.09);
    const fresh = createModel();
    while (fresh.picks < 1) fresh.step(DT);
    expect(fresh.engaged[3]).toBe(1);
    expect(fresh.engaged[4]).toBe(1);
    expect(fresh.engaged.reduce((a, b) => a + b, 0)).toBe(2);
    expect(num(fresh, "hooksLifted")).toBe(2);
    expect(fresh.hookHeights.filter((h) => h > 0).length).toBe(2);
  });

  it("shows the cloth differing from the pattern right after an edit, and catching up", () => {
    const m = createModel();
    run(m, 40);
    expect(m.criterion.met).toBe(true);
    m.setCell(2, 2, !(m.pattern[2 * COLUMNS + 2] === 1));
    expect(num(m, "mismatchedCells")).toBe(1);
    expect(m.criterion.met).toBe(false);
    run(m, 20);
    expect(m.criterion.met).toBe(true);
  });

  it("has no criterion before the first full repeat of the cards", () => {
    const m = createModel();
    run(m, 2);
    expect(num(m, "mismatchedCells")).toBeGreaterThan(0);
    expect(m.criterion.met).toBe(false);
  });

  it("reset returns the lozenge, the crank speed and an unwoven cloth", () => {
    const m = createModel();
    edit(m);
    m.crankOmega = 7;
    run(m, 10);
    m.reset();
    expect(m.metrics).toEqual(createModel().metrics);
    expect(m.crankOmega).toBe(createModel().crankOmega);
    expect(m.cards).toEqual(createModel().cards);
    expect(CELLS).toBe(ROWS * COLUMNS);
  });
});

beforeAll(installFakeCanvas);

describe("E36 sound on the null audio backend (R07)", () => {
  it("clanks once for each row woven and ticks as the cards advance", () => {
    const backend = new NullBackend();
    const rt = createRuntime({
      search: "",
      stringModules: { "../../src/strings/ui.ts": ui, "../../src/strings/E36.ts": strings },
      uiRoot: document.createElement("div"),
      audioBackend: backend,
    });
    const host = new ExhibitHost(rt, exhibit);
    const m = host.core.model as Model;
    rt.audio.setListener({ x: host.plinth.x, y: 1.5, z: host.plinth.z });
    for (let i = 0; i < 12 * 60; i++) {
      rt.sim.run(1 / 60);
      rt.sim.sync(() => true);
    }
    const impulses = backend.events.filter((e): e is Extract<AudioEvent, { type: "impulse" }> => e.type === "impulse");
    expect(m.picks).toBeGreaterThan(4);
    expect(impulses.filter((e) => e.voice.preset === "clank").length).toBe(m.picks);
    expect(impulses.filter((e) => e.voice.preset === "tick").length).toBeGreaterThan(3);
  });
});
