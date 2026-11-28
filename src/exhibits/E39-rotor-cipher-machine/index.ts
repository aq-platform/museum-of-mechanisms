import { defineExhibit } from "../define";
import { MAX_MESSAGE, createModel } from "./model";
import type { RotorModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<RotorModel>({
  id: "E39",
  parts: ["keyboard", "lampboard", "rightRotor", "middleRotor", "leftRotor", "reflector", "windows", "case"],
  readouts: [
    { key: "keyPresses", unit: "count" },
    { key: "keysPerSecond", unit: "frequency" },
  ],
  createModel,
  controls: (m) => [
    { id: "message", kind: "text", maxLength: MAX_MESSAGE, get: () => m.message, set: (v) => (m.message = v) },
    { id: "start", kind: "text", maxLength: 3, get: () => m.start, set: (v) => (m.start = v) },
    { id: "rate", kind: "slider", min: 0.5, max: 8, step: 0.5, unit: "frequency", get: () => m.rate, set: (v) => (m.rate = v) },
    { id: "retype", kind: "button", run: () => m.restart() },
  ],
  createView,
});

