import { defineExhibit } from "../define";
import { COLUMNS, CRANK_MAX, CRANK_MIN, ROWS, createModel } from "./model";
import type { JacquardModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<JacquardModel>({
  id: "E36",
  parts: ["frame", "crank", "cylinder", "cards", "hooks", "griffe", "warp", "cloth"],
  readouts: [
    { key: "crankOmega", unit: "angularSpeed" },
    { key: "picksPerSecond", unit: "frequency" },
    { key: "picks", unit: "count" },
    { key: "hooksLifted", unit: "count" },
    { key: "mismatchedCells", unit: "count" },
  ],
  showpiece: {
    // Every part moves along its own line, clear of the others; parts that turn move along their axis or away from it.
    exploded: {
      frame: [0, 0, 0],
      crank: [0.5, 0, 0],
      cylinder: [0, 0.2, -0.6],
      cards: [0, 0.85, -0.6],
      hooks: [0, 0.9, 0],
      griffe: [0, 0.4, 0],
      warp: [0, -0.3, 0],
      cloth: [0, 0.1, 0.6],
    },
    steps: [["cards", "cylinder"], ["hooks", "griffe"], ["warp", "cloth"]],
  },
  createModel,
  controls: (m) => [
    { id: "crank", kind: "slider", min: CRANK_MIN, max: CRANK_MAX, step: 0.1, unit: "angularSpeed", get: () => m.crankOmega, set: (v) => (m.crankOmega = v) },
    {
      id: "pattern",
      kind: "grid",
      rows: ROWS,
      cols: COLUMNS,
      get: (r, c) => m.pattern[r * COLUMNS + c] === 1,
      set: (r, c, on) => m.setCell(r, c, on),
    },
    { id: "clear", kind: "button", run: () => m.clearPattern() },
    { id: "restore", kind: "button", run: () => m.restorePattern() },
  ],
  createView,
});
