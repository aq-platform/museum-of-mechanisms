import { defineExhibit } from "../define";
import { CYCLE_MAX, CYCLE_MIN, MODES, createModel } from "./model";
import type { AdderModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<AdderModel>({
  id: "E38",
  parts: ["rocker", "hopper", "carryChute", "dropTube", "marble", "tray", "backboard", "casing", "loader"],
  readouts: [
    { key: "sum", unit: "count" },
    { key: "expectedSum", unit: "count" },
    { key: "pairsVerified", unit: "count" },
    { key: "errors", unit: "count" },
    { key: "settleTime", unit: "time" },
  ],
  createModel,
  controls: (m) => [
    { id: "mode", kind: "select", options: MODES, get: () => m.mode, set: (v) => (m.mode = v === "manual" ? "manual" : "sweep") },
    {
      id: "inputA",
      kind: "number",
      min: 0,
      max: 15,
      step: 1,
      unit: "count",
      get: () => m.inputA,
      set: (v) => {
        m.mode = "manual";
        m.inputA = Math.round(v);
      },
    },
    {
      id: "inputB",
      kind: "number",
      min: 0,
      max: 15,
      step: 1,
      unit: "count",
      get: () => m.inputB,
      set: (v) => {
        m.mode = "manual";
        m.inputB = Math.round(v);
      },
    },
    { id: "cycleTime", kind: "slider", min: CYCLE_MIN, max: CYCLE_MAX, step: 0.1, unit: "time", get: () => m.cycleTime, set: (v) => (m.cycleTime = v) },
  ],
  createView,
});
