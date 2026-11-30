import { defineExhibit } from "../define";
import { MAX_LETTERS, PACE, createModel } from "./model";
import type { WritingAutomatonModel } from "./model";
import { createView } from "./view";

export const PARTS = ["base", "paper", "camShaft", "followers", "levers", "carriage", "pen", "drive", "housing"] as const;

export const exhibit = defineExhibit<WritingAutomatonModel>({
  id: "E40",
  parts: PARTS,
  readouts: [
    { key: "shaftOmega", unit: "angularSpeed" },
    { key: "penSpeed", unit: "speed" },
    { key: "inkLength", unit: "length" },
    { key: "turns", unit: "count" },
  ],
  showpiece: {
    // Offsets are in the root's frame; the cams turn inside the cam shaft's group, so the displacement never turns with them.
    exploded: {
      base: [0, 0, 0],
      paper: [0, 0.45, 0.55],
      camShaft: [0, 0, -0.2],
      followers: [0, 0.45, -0.3],
      levers: [0, 0.8, -0.2],
      carriage: [0, 0.45, 0.45],
      pen: [0, 0.9, 0.55],
      drive: [0.55, 0, -0.3],
      housing: [0, 1.75, 0],
    },
    steps: [["drive", "camShaft"], ["followers", "levers"], ["carriage", "pen", "paper"]],
  },
  createModel,
  controls: (m) => [
    { id: "word", kind: "text", maxLength: MAX_LETTERS, get: () => m.word, set: (v) => (m.word = v) },
    { id: "pace", kind: "slider", min: PACE.min, max: PACE.max, step: PACE.step, unit: "ratio", get: () => m.pace, set: (v) => (m.pace = v) },
    { id: "rewrite", kind: "button", run: () => m.rewrite() },
  ],
  createView,
});
