import { defineExhibit } from "../define";
import { K_MAX, K_MIN, SPEED_MAX, SPEED_MIN, createModel } from "./model";
import type { WankelModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<WankelModel>({
  id: "E28",
  parts: [
    "housing",
    "rotor",
    "apexSeals",
    "eccentricShaft",
    "fixedGear",
    "rotorGear",
    "combustionChambers",
    "sparkPlug",
    "frontPlate",
  ],
  readouts: [
    { key: "shaftSpeed", unit: "angularSpeed" },
    { key: "rotorSpeed", unit: "angularSpeed" },
    { key: "rotorToShaftRatio", unit: "ratio" },
    { key: "apexDeviationMaxFraction", unit: "none" },
    { key: "sparkCount", unit: "count" },
  ],
  showpiece: {
    exploded: {
      housing: [0, 0, 0],
      rotor: [0, 0, 0.55],
      apexSeals: [0, 0, 0.8],
      eccentricShaft: [0, 0, -1],
      fixedGear: [0, 0, -0.55],
      rotorGear: [0, 0, 0.25],
      combustionChambers: [0, 0, 1.05],
      sparkPlug: [0, 0.5, 0],
      frontPlate: [0, 0, 1.2],
    },
    steps: [["housing", "combustionChambers"], ["rotor", "apexSeals"], ["fixedGear", "rotorGear", "eccentricShaft"]],
  },
  createModel,
  controls: (m) => [
    { id: "shaftSpeed", kind: "slider", min: SPEED_MIN, max: SPEED_MAX, step: 0.5, unit: "angularSpeed", get: () => m.shaftSpeed, set: (v) => (m.shaftSpeed = v) },
    { id: "radiusRatio", kind: "slider", min: K_MIN, max: K_MAX, step: 0.1, unit: "ratio", get: () => m.radiusRatio, set: (v) => (m.radiusRatio = v) },
  ],
  createView,
});
