import { defineExhibit } from "../define";
import { createModel, MAX_SCALE, MIN_SCALE, PRESETS } from "./model";
import type { PantographModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<PantographModel>({
  id: "E22",
  parts: ["pivot", "longArm", "returnArm", "tracerArm", "pencilArm", "stylus", "pencil", "board"],
  readouts: [
    { key: "scale", unit: "ratio" },
    { key: "copyRatio", unit: "ratio" },
    { key: "tracerLength", unit: "length" },
    { key: "pencilLength", unit: "length" },
  ],
  createModel,
  controls: (m) => [
    { id: "scale", kind: "slider", min: MIN_SCALE, max: MAX_SCALE, step: 0.1, unit: "ratio", get: () => m.scale, set: (v) => m.setScale(v) },
    { id: "pad", kind: "pad", presets: PRESETS, draw: (path) => m.setPath(path) },
  ],
  createView,
});
