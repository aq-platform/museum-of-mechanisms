import { defineExhibit } from "../define";
import { createModel, RADIUS_MAX, RADIUS_MIN, TORQUE_MAX, TORQUE_MIN } from "./model";
import type { VergeModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<VergeModel>({
  id: "E02",
  parts: ["foliot", "weights", "verge", "pallets", "crownWheel", "frame", "casing"],
  readouts: [
    { key: "beatRate", unit: "frequency" },
    { key: "weightRadius", unit: "length" },
    { key: "driveTorque", unit: "torque" },
    { key: "ticks", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "weightRadius", kind: "slider", min: RADIUS_MIN, max: RADIUS_MAX, step: 0.01, unit: "length", get: () => m.weightRadius, set: (v) => (m.weightRadius = v) },
    { id: "driveTorque", kind: "slider", min: TORQUE_MIN, max: TORQUE_MAX, step: 0.01, unit: "torque", get: () => m.driveTorque, set: (v) => (m.driveTorque = v) },
  ],
  createView,
});
