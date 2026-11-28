import { defineExhibit } from "../define";
import { CRANK, DEG, IMMERSION, TILT } from "./geometry";
import { createModel } from "./model";
import type { ScrewModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<ScrewModel>({
  id: "E29",
  parts: ["screw", "shaft", "trough", "lowerTank", "upperTank", "water", "returnPipe", "gears", "crank", "support"],
  readouts: [
    { key: "rotationSpeed", unit: "angularSpeed" },
    { key: "flowRate", unit: "flow" },
    { key: "liftHeight", unit: "length" },
  ],
  createModel,
  controls: (m) => [
    { id: "crankSpeed", kind: "slider", min: CRANK.min, max: CRANK.max, step: 0.1, unit: "angularSpeed", get: () => m.crankSpeed, set: (v) => (m.crankSpeed = v) },
    { id: "tilt", kind: "slider", min: TILT.min, max: TILT.max, step: 0.5 * DEG, unit: "angle", get: () => m.tilt, set: (v) => (m.tilt = v) },
    { id: "immersion", kind: "slider", min: IMMERSION.min, max: IMMERSION.max, step: 0.05, unit: "none", get: () => m.immersion, set: (v) => (m.immersion = v) },
  ],
  createView,
});
