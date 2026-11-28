import { defineExhibit } from "../define";
import { COEFFICIENT_A, COEFFICIENT_B, COEFFICIENT_C, CRANK_SPEED, createModel } from "./model";
import type { DifferenceEngineModel } from "./model";
import { createView } from "./view";

export const PARTS = ["valueColumn", "firstDifferenceColumn", "secondDifferenceColumn", "crank", "paper", "casing", "transferGears", "frame"] as const;

export const exhibit = defineExhibit<DifferenceEngineModel>({
  id: "E34",
  parts: PARTS,
  readouts: [
    { key: "crankSpeed", unit: "angularSpeed" },
    { key: "valueColumn", unit: "count" },
    { key: "firstDifferenceColumn", unit: "count" },
    { key: "secondDifferenceColumn", unit: "count" },
    { key: "rowsPrinted", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "coefficientA", kind: "slider", ...COEFFICIENT_A, step: 1, unit: "none", get: () => m.coefficientA, set: (v) => (m.coefficientA = v) },
    { id: "coefficientB", kind: "slider", ...COEFFICIENT_B, step: 1, unit: "none", get: () => m.coefficientB, set: (v) => (m.coefficientB = v) },
    { id: "coefficientC", kind: "slider", ...COEFFICIENT_C, step: 1, unit: "none", get: () => m.coefficientC, set: (v) => (m.coefficientC = v) },
    { id: "crankSpeed", kind: "slider", min: CRANK_SPEED.min, max: CRANK_SPEED.max, step: 0.1, unit: "angularSpeed", get: () => m.crankSpeed, set: (v) => (m.crankSpeed = v) },
    { id: "reload", kind: "button", run: () => m.reload() },
  ],
  createView,
});
