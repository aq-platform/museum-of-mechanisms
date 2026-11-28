import { defineExhibit } from "../define";
import { MOTOR_MAX, MOTOR_MIN, SLOTS, TEETH, createModel } from "./model";
import type { MusicBoxModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<MusicBoxModel>({
  id: "E37",
  parts: ["cylinder", "pins", "comb", "drive", "case", "base", "spring"],
  readouts: [
    { key: "cylinderOmega", unit: "angularSpeed" },
    { key: "plucksPerSecond", unit: "frequency" },
    { key: "notesPlayed", unit: "count" },
    { key: "pinCount", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "tempo", kind: "slider", min: MOTOR_MIN, max: MOTOR_MAX, step: 0.1, unit: "angularSpeed", get: () => m.motorOmega, set: (v) => (m.motorOmega = v) },
    {
      id: "pins",
      kind: "grid",
      rows: TEETH,
      cols: SLOTS,
      // Row 0 is the highest tooth, so the picture reads like the comb.
      get: (r, c) => m.pins[TEETH - 1 - r]?.[c] ?? false,
      set: (r, c, on) => m.setPin(TEETH - 1 - r, c, on),
    },
    { id: "clear", kind: "button", run: () => m.clearPins() },
    { id: "restore", kind: "button", run: () => m.restoreMelody() },
  ],
  createView,
});
