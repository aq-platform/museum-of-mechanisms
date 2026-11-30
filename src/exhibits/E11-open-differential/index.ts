import { defineExhibit } from "../define";
import { CARRIER_SPEED_MAX, createModel } from "./model";
import type { DifferentialModel } from "./model";
import { createView } from "./view";

export const PARTS = [
  "drivePinion",
  "ringGear",
  "carrier",
  "spiderGears",
  "leftSideGear",
  "rightSideGear",
  "leftWheel",
  "rightWheel",
  "leftBrake",
  "rightBrake",
] as const;

export const exhibit = defineExhibit<DifferentialModel>({
  id: "E11",
  parts: PARTS,
  readouts: [
    { key: "carrierSpeed", unit: "angularSpeed" },
    { key: "leftSpeed", unit: "angularSpeed" },
    { key: "rightSpeed", unit: "angularSpeed" },
    { key: "meanOutputSpeed", unit: "angularSpeed" },
    { key: "freeWheelRatio", unit: "ratio" },
  ],
  createModel,
  controls: (m) => [
    { id: "carrierSpeed", kind: "slider", min: 0, max: CARRIER_SPEED_MAX, step: 0.1, unit: "angularSpeed", get: () => m.targetSpeed, set: (v) => (m.targetSpeed = v) },
    { id: "leftDrag", kind: "slider", min: 0, max: 1, step: 0.01, unit: "none", get: () => m.leftDrag, set: (v) => (m.leftDrag = v) },
    { id: "rightDrag", kind: "slider", min: 0, max: 1, step: 0.01, unit: "none", get: () => m.rightDrag, set: (v) => (m.rightDrag = v) },
    { id: "holdLeft", kind: "toggle", get: () => m.leftHeld, set: (v) => (m.leftHeld = v) },
    { id: "holdRight", kind: "toggle", get: () => m.rightHeld, set: (v) => (m.rightHeld = v) },
  ],
  createView,
});
