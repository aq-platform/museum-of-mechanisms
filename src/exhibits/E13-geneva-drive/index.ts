import { defineExhibit } from "../define";
import { createModel } from "./model";
import type { GenevaModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<GenevaModel>({
  id: "E13",
  parts: ["driver", "pin", "wheel", "slotLining", "lockingDisc", "baseplate", "casing"],
  readouts: [
    { key: "inputSpeed", unit: "angularSpeed" },
    { key: "outputSpeed", unit: "angularSpeed" },
    { key: "lastTurnAdvance", unit: "angle" },
    { key: "indexCount", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "speed", kind: "slider", min: 0.5, max: 12, step: 0.5, unit: "angularSpeed", get: () => m.speed, set: (v) => (m.speed = v) },
    { id: "reverse", kind: "toggle", get: () => m.reversed, set: (v) => (m.reversed = v) },
  ],
  createView,
});
