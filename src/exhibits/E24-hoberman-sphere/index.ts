import { defineExhibit } from "../define";
import { PERIOD_MAX, PERIOD_MIN, THROW_MAX, THROW_MIN, createModel } from "./model";
import type { HobermanModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<HobermanModel>({
  id: "E24",
  parts: ["strut", "link", "hub", "pivot", "crank", "rod", "drum", "mast", "collar"],
  readouts: [
    { key: "envelopeRadius", unit: "length" },
    { key: "radiusRatio", unit: "ratio" },
    { key: "halfAngle", unit: "angle" },
    { key: "jointsConnected", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "period", kind: "slider", min: PERIOD_MIN, max: PERIOD_MAX, step: 0.5, unit: "time", get: () => m.period, set: (v) => (m.period = v) },
    { id: "throw", kind: "slider", min: THROW_MIN, max: THROW_MAX, step: 0.01, unit: "ratio", get: () => m.crankThrow, set: (v) => (m.crankThrow = v) },
  ],
  createView,
});
