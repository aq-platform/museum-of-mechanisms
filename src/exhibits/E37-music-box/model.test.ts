// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { installFakeCanvas } from "../../../tests/exhibits/check";
import { createRuntime } from "../../core/runtime";
import { NullBackend } from "../../audio/null-backend";
import type { AudioEvent } from "../../audio/null-backend";
import { ExhibitHost } from "../host";
import * as strings from "../../strings/E37";
import * as ui from "../../strings/ui";
import { MELODY, MIN_NOTES, MOTOR_MAX, MOTOR_MIN, createModel } from "./model";
import { exhibit } from "./index";

const DT = 1 / 120;
const run = (m: ReturnType<typeof createModel>, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * 120); i++) m.step(DT);
};
const num = (m: ReturnType<typeof createModel>, key: string): number => m.metrics[key] as number;

describe("E37 music box model (criterion: a tune of at least 16 notes)", () => {
  for (const motor of [undefined, MOTOR_MIN, MOTOR_MAX]) {
    it(`plucks at least ${MIN_NOTES} notes per turn at motor speed ${motor ?? "default"}`, () => {
      const m = createModel();
      if (motor !== undefined) m.motorOmega = motor;
      run(m, 60);
      const turns = num(m, "revolutions");
      expect(turns).toBeGreaterThan(1);
      expect(num(m, "notesLastTurn")).toBe(MELODY.length);
      expect(num(m, "notesLastTurn")).toBeGreaterThanOrEqual(MIN_NOTES);
      // Notes sounded follow the kinematics: pins per turn times turns completed (to within the partial turn).
      expect(Math.abs(num(m, "notesPlayed") - turns * MELODY.length)).toBeLessThan(MELODY.length);
      expect(num(m, "cylinderOmega")).toBeCloseTo(num(m, "motorOmega") / num(m, "gearRatio"), 9);
      expect(m.criterion.met).toBe(true);
    });
  }

  it("loses the criterion when pins are removed and gets it back when the tune is restored", () => {
    const m = createModel();
    m.setPin(MELODY[0] ?? 0, 0, false);
    run(m, 20);
    expect(m.criterion.met).toBe(false);
    m.restoreMelody();
    run(m, 20);
    expect(m.criterion.met).toBe(true);
  });

  it("reset returns the tune, the speed and the start angle", () => {
    const m = createModel();
    m.clearPins();
    m.motorOmega = 7;
    run(m, 5);
    m.reset();
    expect(m.pinCount).toBe(MELODY.length);
    expect(m.motorOmega).toBe(createModel().motorOmega);
    expect(m.metrics).toEqual(createModel().metrics);
  });
});

beforeAll(installFakeCanvas);

describe("E37 sound on the null audio backend (R07)", () => {
  function play(edit?: (m: ReturnType<typeof createModel>) => void): number[] {
    const backend = new NullBackend();
    const rt = createRuntime({
      search: "",
      stringModules: { "../../src/strings/ui.ts": ui, "../../src/strings/E37.ts": strings },
      uiRoot: document.createElement("div"),
      audioBackend: backend,
    });
    const host = new ExhibitHost(rt, exhibit);
    const m = host.core.model as ReturnType<typeof createModel>;
    edit?.(m);
    rt.audio.setListener({ x: host.plinth.x, y: 1.5, z: host.plinth.z });
    for (let i = 0; i < 9 * 60; i++) {
      rt.sim.run(1 / 60);
      rt.sim.sync(() => true);
    }
    return backend.events.filter((e): e is Extract<AudioEvent, { type: "impulse" }> => e.type === "impulse").map((e) => e.voice.pitch);
  }

  it("sounds at least 16 notes in one turn, and the list changes when a pin moves", () => {
    const original = play();
    expect(original.length).toBeGreaterThanOrEqual(MIN_NOTES);
    const moved = play((m) => {
      m.setPin(MELODY[3] ?? 0, 3, false);
      m.setPin(0, 3, true);
    });
    expect(moved.length).toBeGreaterThanOrEqual(MIN_NOTES);
    expect(moved).not.toEqual(original);
  });
});
