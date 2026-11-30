import { defineExhibit } from "../define";
import { createModel, RATE_MAX, RATE_MIN } from "./model";
import type { GoingTrainModel } from "./model";
import { createView } from "./view";

export const PARTS = ["plate", "centreWheel", "thirdWheel", "escapement", "secondsHand", "minuteHand", "hourHand", "motionWork", "crystal"] as const;

export const exhibit = defineExhibit<GoingTrainModel>({
  id: "E05",
  parts: PARTS,
  readouts: [
    { key: "secondsPerMinute", unit: "ratio" },
    { key: "minutesPerHour", unit: "ratio" },
    { key: "clockSeconds", unit: "time" },
  ],
  createModel,
  controls: (m) => [
    { id: "clockRate", kind: "slider", min: RATE_MIN, max: RATE_MAX, step: 1, unit: "ratio", get: () => m.clockRate, set: (v) => (m.clockRate = v) },
  ],
  createView,
});
