import { defineExhibit } from "../define";
import { CRANK_SPEED_MAX, CRANK_SPEED_MIN, GAITS, createModel } from "./model";
import type { WalkerModel } from "./model";
import { createView } from "./view";

export const PARTS = ["track", "body", "crankshaft", "legs", "feet", "motor"] as const;

export const exhibit = defineExhibit<WalkerModel>({
  id: "E19",
  parts: PARTS,
  readouts: [
    { key: "bodySpeed", unit: "speed" },
    { key: "stanceFeet", unit: "count" },
    { key: "stanceSlipPercent", unit: "none" },
    { key: "distance", unit: "length" },
    { key: "footfalls", unit: "count" },
  ],
  showpiece: {
    exploded: {
      track: [0, 0, 0],
      feet: [0, 0.2, 0],
      legs: [0, 0.5, 0],
      body: [0, 0.8, 0],
      crankshaft: [0, 1.1, 0],
      motor: [0, 1.4, 0],
    },
    steps: [["motor", "crankshaft"], ["legs", "body"], ["feet", "track"]],
  },
  createModel,
  controls: (m) => [
    { id: "crankSpeed", kind: "slider", min: CRANK_SPEED_MIN, max: CRANK_SPEED_MAX, step: 0.1, unit: "angularSpeed", get: () => m.crankSpeed, set: (v) => (m.crankSpeed = v) },
    { id: "gait", kind: "select", options: GAITS, get: () => m.gait, set: (v) => (m.gait = v === "wave" ? "wave" : "alternating") },
    { id: "turnAround", kind: "button", run: () => m.turnAround() },
  ],
  createView,
});
