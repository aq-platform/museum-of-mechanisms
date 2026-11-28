import { defineExhibit } from "../define";
import { createModel, RATIO_MAX, RATIO_MIN } from "./model";
import type { BeltCvtModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<BeltCvtModel>({
  id: "E16",
  parts: ["drivePulley", "drivenPulley", "belt", "inputShaft", "outputShaft", "shiftScrew", "casing"],
  readouts: [
    { key: "ratio", unit: "ratio" },
    { key: "outputSpeed", unit: "angularSpeed" },
    { key: "driveRadius", unit: "length" },
    { key: "drivenRadius", unit: "length" },
    { key: "beltLength", unit: "length" },
  ],
  createModel,
  controls: (m) => [
    {
      id: "ratio",
      kind: "slider",
      min: RATIO_MIN,
      max: RATIO_MAX,
      step: 0.01,
      unit: "ratio",
      get: () => (m.sweep ? m.ratio : m.targetRatio),
      set: (v) => {
        m.sweep = false;
        m.targetRatio = v;
      },
    },
    { id: "sweep", kind: "toggle", get: () => m.sweep, set: (v) => {
        if (!v) m.targetRatio = m.ratio;
        m.sweep = v;
      },
    },
    { id: "inputSpeed", kind: "slider", min: 1, max: 12, step: 0.5, unit: "angularSpeed", get: () => m.inputSpeed, set: (v) => (m.inputSpeed = v) },
  ],
  createView,
});
