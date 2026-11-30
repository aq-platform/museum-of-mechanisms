import { defineExhibit } from "../define";
import { LIMITS, createModel } from "./model";
import type { StirlingModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<StirlingModel>({
  id: "E27",
  parts: ["displacer", "powerPiston", "cylinder", "hotCap", "coolingFins", "flywheel", "crankshaft", "pistonRods", "displacerRod", "pvDiagram"],
  readouts: [
    { key: "shaftSpeed", unit: "angularSpeed" },
    { key: "displacerLead", unit: "angle" },
    { key: "pressure", unit: "pressure" },
    { key: "maxPressure", unit: "pressure" },
    { key: "minPressure", unit: "pressure" },
  ],
  createModel,
  controls: (m) => [
    { id: "hotTemperature", kind: "slider", ...LIMITS.hotTemperature, step: 10, unit: "none", get: () => m.hotTemperature, set: (v) => (m.hotTemperature = v) },
    { id: "loadTorque", kind: "slider", ...LIMITS.loadTorque, step: 0.01, unit: "torque", get: () => m.loadTorque, set: (v) => (m.loadTorque = v) },
    { id: "flick", kind: "button", run: () => m.flick() },
  ],
  createView,
});
