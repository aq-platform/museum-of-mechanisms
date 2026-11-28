import { defineExhibit } from "../define";
import { LIMITS, createModel } from "./model";
import type { PressModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<PressModel>({
  id: "E30",
  parts: ["smallPiston", "handle", "pipe", "checkValve", "casing", "largeRam", "platen", "load", "fluid"],
  readouts: [
    { key: "areaRatio", unit: "ratio" },
    { key: "pressure", unit: "pressure" },
    { key: "outputForce", unit: "force" },
    { key: "forceRatio", unit: "ratio" },
    { key: "displacementRatio", unit: "ratio" },
    { key: "platenHeight", unit: "length" },
  ],
  createModel,
  controls: (m) => [
    { id: "smallRadius", kind: "slider", ...LIMITS.smallRadius, step: 0.001, unit: "length", get: () => m.smallRadius, set: (v) => (m.smallRadius = v) },
    { id: "largeRadius", kind: "slider", ...LIMITS.largeRadius, step: 0.001, unit: "length", get: () => m.largeRadius, set: (v) => (m.largeRadius = v) },
    { id: "inputForce", kind: "slider", ...LIMITS.inputForce, step: 5, unit: "force", get: () => m.inputForce, set: (v) => (m.inputForce = v) },
    { id: "loadMass", kind: "slider", ...LIMITS.loadMass, step: 10, unit: "mass", get: () => m.loadMass, set: (v) => (m.loadMass = v) },
    { id: "pumping", kind: "toggle", get: () => m.pumping, set: (v) => (m.pumping = v) },
    { id: "release", kind: "button", run: () => m.release() },
  ],
  createView,
});
