import { defineExhibit } from "../define";
import { FIXED_MEMBERS, FLEX_TEETH_MAX, FLEX_TEETH_MIN, INPUT_SPEED_MAX, INPUT_SPEED_MIN, createModel } from "./model";
import type { FixedMember, StrainWaveModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<StrainWaveModel>({
  id: "E14",
  parts: ["flexSpline", "circularSpline", "waveGenerator", "bearing", "inputShaft", "cupFlange", "housing", "base"],
  readouts: [
    { key: "reduction", unit: "ratio" },
    { key: "inputSpeed", unit: "angularSpeed" },
    { key: "outputSpeed", unit: "angularSpeed" },
    { key: "flexDeflection", unit: "length" },
    { key: "engagedTeeth", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "flexTeeth", kind: "slider", min: FLEX_TEETH_MIN, max: FLEX_TEETH_MAX, step: 2, unit: "count", get: () => m.flexTeeth, set: (v) => (m.flexTeeth = v) },
    { id: "fixed", kind: "select", options: FIXED_MEMBERS, get: () => m.fixed, set: (v) => (m.fixed = v as FixedMember) },
    { id: "inputSpeed", kind: "slider", min: INPUT_SPEED_MIN, max: INPUT_SPEED_MAX, step: 0.5, unit: "angularSpeed", get: () => m.inputSpeed, set: (v) => (m.inputSpeed = v) },
  ],
  createView,
});
