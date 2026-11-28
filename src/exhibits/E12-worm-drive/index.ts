import { defineExhibit } from "../define";
import { createModel, DRIVES, STARTS_MAX, STARTS_MIN } from "./model";
import type { WormDriveModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<WormDriveModel>({
  id: "E12",
  parts: ["worm", "wheel", "wormShaft", "wheelShaft", "bearingBlocks", "thrustBearing", "casing"],
  readouts: [
    { key: "reduction", unit: "ratio" },
    { key: "wormSpeed", unit: "angularSpeed" },
    { key: "wheelSpeed", unit: "angularSpeed" },
    { key: "outputTorque", unit: "torque" },
    { key: "leadAngle", unit: "angle" },
    { key: "efficiency", unit: "ratio" },
  ],
  createModel,
  controls: (m) => [
    { id: "drive", kind: "select", options: DRIVES, get: () => m.drive, set: (v) => (m.drive = v === "wheel" ? "wheel" : "worm") },
    { id: "starts", kind: "slider", min: STARTS_MIN, max: STARTS_MAX, step: 1, unit: "count", get: () => m.starts, set: (v) => m.setStarts(v) },
    { id: "inputSpeed", kind: "slider", min: 2, max: 20, step: 0.5, unit: "angularSpeed", get: () => m.inputSpeed, set: (v) => (m.inputSpeed = v) },
    { id: "inputTorque", kind: "slider", min: 0.5, max: 10, step: 0.5, unit: "torque", get: () => m.inputTorque, set: (v) => (m.inputTorque = v) },
  ],
  createView,
});
