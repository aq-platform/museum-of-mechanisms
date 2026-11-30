import { defineExhibit } from "../define";
import { createModel, MAX_BEND } from "./model";
import type { UniversalJointModel } from "./model";
import { createView } from "./view";

export const PARTS = ["base", "inputShaft", "yokes", "cross", "intermediateShaft", "outputShaft", "dial", "speedPlot", "boots", "bendGuide"] as const;

export const exhibit = defineExhibit<UniversalJointModel>({
  id: "E21",
  parts: PARTS,
  readouts: [
    { key: "inputSpeed", unit: "angularSpeed" },
    { key: "singleOutputSpeed", unit: "angularSpeed" },
    { key: "doubleOutputSpeed", unit: "angularSpeed" },
    { key: "singleSpeedRatio", unit: "ratio" },
    { key: "doubleSpeedRatio", unit: "ratio" },
    { key: "singleFluctuation", unit: "none" },
    { key: "doubleFluctuation", unit: "none" },
  ],
  createModel,
  controls: (m) => [
    { id: "bendAngle", kind: "slider", min: 0, max: MAX_BEND, step: 0.005, unit: "angle", get: () => m.bend, set: (v) => (m.bend = v) },
    { id: "inputSpeed", kind: "slider", min: 0.5, max: 12, step: 0.1, unit: "angularSpeed", get: () => m.inputSpeed, set: (v) => (m.inputSpeed = v) },
    { id: "phasing", kind: "select", options: ["inPhase", "quarterTurn"], get: () => m.phasing, set: (v) => (m.phasing = v === "quarterTurn" ? "quarterTurn" : "inPhase") },
  ],
  createView,
});
