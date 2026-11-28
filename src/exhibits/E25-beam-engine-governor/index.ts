import { defineExhibit } from "../define";
import { createModel } from "./model";
import type { GovernorModel } from "./model";
import { createView } from "./view";

export const PARTS = ["flywheel", "beam", "cylinder", "piston", "connectingRod", "governorBalls", "sleeve", "throttleValve", "frame"] as const;

export const exhibit = defineExhibit<GovernorModel>({
  id: "E25",
  parts: PARTS,
  readouts: [
    { key: "speed", unit: "angularSpeed" },
    { key: "ballAngle", unit: "angle" },
    { key: "throttle", unit: "none" },
    { key: "load", unit: "torque" },
  ],
  createModel,
  controls: (m) => [
    { id: "setPoint", kind: "slider", min: 2.6, max: 3.4, step: 0.05, unit: "angularSpeed", get: () => m.setPoint, set: (v) => (m.setPoint = v) },
    { id: "load", kind: "slider", min: 20, max: 60, step: 1, unit: "torque", get: () => m.load, set: (v) => (m.load = v) },
    { id: "heavy", kind: "toggle", get: () => m.heavy, set: (v) => (m.heavy = v) },
  ],
  createView,
});

