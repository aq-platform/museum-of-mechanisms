import { defineExhibit } from "../define";
import { createModel, TRAIN_RATE_MAX, TRAIN_RATE_MIN } from "./model";
import type { FuseeModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<FuseeModel>({
  id: "E04",
  parts: ["barrel", "mainspring", "fusee", "chain", "greatWheel", "windingSquare", "frame", "plot"],
  readouts: [
    { key: "outputTorque", unit: "torque" },
    { key: "springTorque", unit: "torque" },
    { key: "plainTorque", unit: "torque" },
    { key: "chainRadius", unit: "length" },
    { key: "springTurns", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "fusee", kind: "toggle", get: () => m.fusee, set: (v) => m.setFusee(v) },
    { id: "trainRate", kind: "slider", min: TRAIN_RATE_MIN, max: TRAIN_RATE_MAX, step: 0.05, unit: "angularSpeed", get: () => m.trainRate, set: (v) => (m.trainRate = Math.min(TRAIN_RATE_MAX, Math.max(TRAIN_RATE_MIN, v))) },
    { id: "autoWind", kind: "toggle", get: () => m.autoWind, set: (v) => (m.autoWind = v) },
    { id: "wind", kind: "button", run: () => m.wind() },
  ],
  createView,
});
