import { defineExhibit } from "../define";
import { createModel, LIMITS } from "./model";
import type { SliderYokeModel } from "./model";
import { createView } from "./view";

export const PARTS = ["frame", "crank", "connectingRod", "sliderPiston", "yoke", "yokePiston", "cylinders", "plot"] as const;

export const exhibit = defineExhibit<SliderYokeModel>({
  id: "E20",
  parts: PARTS,
  readouts: [
    { key: "crankAngle", unit: "angle" },
    { key: "sliderDisplacement", unit: "length" },
    { key: "yokeDisplacement", unit: "length" },
    { key: "rodRatio", unit: "ratio" },
    { key: "strokes", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "crankRadius", kind: "slider", ...LIMITS.crankRadius, step: 0.005, unit: "length", get: () => m.crankRadius, set: (v) => (m.crankRadius = v) },
    { id: "rodLength", kind: "slider", ...LIMITS.rodLength, step: 0.01, unit: "length", get: () => m.rodLength, set: (v) => (m.rodLength = v) },
    { id: "crankSpeed", kind: "slider", ...LIMITS.crankSpeed, step: 0.1, unit: "angularSpeed", get: () => m.crankSpeed, set: (v) => (m.crankSpeed = v) },
  ],
  createView,
});
