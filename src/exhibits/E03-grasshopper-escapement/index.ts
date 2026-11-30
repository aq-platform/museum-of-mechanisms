import { defineExhibit } from "../define";
import { createModel, DRAG_RANGE, LENGTH_RANGE, TORQUE_RANGE } from "./model";
import type { EscapementModel } from "./model";
import { createView } from "./view";

export const PARTS = ["escapeWheel", "entryPallet", "exitPallet", "pendulum", "bob", "backplate", "barrel", "case"] as const;

export const exhibit = defineExhibit<EscapementModel>({
  id: "E03",
  parts: PARTS,
  readouts: [
    { key: "period", unit: "time" },
    { key: "amplitude", unit: "angle" },
    { key: "teethAdvanced", unit: "count" },
    { key: "slideEvents", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "length", kind: "slider", min: LENGTH_RANGE.min, max: LENGTH_RANGE.max, step: 0.05, unit: "length", get: () => m.length, set: (v) => (m.length = v) },
    { id: "torque", kind: "slider", min: TORQUE_RANGE.min, max: TORQUE_RANGE.max, step: 0.005, unit: "torque", get: () => m.driveTorque, set: (v) => (m.driveTorque = v) },
    { id: "drag", kind: "slider", min: DRAG_RANGE.min, max: DRAG_RANGE.max, step: 0.005, unit: "none", get: () => m.drag, set: (v) => (m.drag = v) },
  ],
  createView,
});
