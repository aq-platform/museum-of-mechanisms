import { defineExhibit } from "../define";
import { AMPLITUDE_MAX, AMPLITUDE_MIN, LIFT_MAX, LIFT_MIN, createModel } from "./model";
import type { TourbillonModel } from "./model";
import { createView } from "./view";

export const PARTS = ["mainplate", "case", "goingTrain", "cage", "fixedWheel", "escapeWheel", "lever", "balance", "hairspring"] as const;

export const exhibit = defineExhibit<TourbillonModel>({
  id: "E07",
  parts: PARTS,
  readouts: [
    { key: "cageAngle", unit: "angle" },
    { key: "cagePeriod", unit: "time" },
    { key: "cageTurns", unit: "count" },
    { key: "balanceAmplitude", unit: "angle" },
    { key: "balanceFrequency", unit: "frequency" },
    { key: "impulseFraction", unit: "none" },
  ],
  createModel,
  controls: (m) => [
    { id: "amplitude", kind: "slider", min: AMPLITUDE_MIN, max: AMPLITUDE_MAX, step: 0.05, unit: "angle", get: () => m.amplitudeTarget, set: (v) => (m.amplitudeTarget = v) },
    { id: "lift", kind: "slider", min: LIFT_MIN, max: LIFT_MAX, step: 0.01, unit: "angle", get: () => m.lift, set: (v) => (m.lift = v) },
  ],
  createView,
});
