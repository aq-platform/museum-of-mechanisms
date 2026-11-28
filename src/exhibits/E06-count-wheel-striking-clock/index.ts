import { defineExhibit } from "../define";
import { createModel, RATE_MAX, RATE_MIN } from "./model";
import type { CountWheelClockModel } from "./model";
import { createView } from "./view";

export const PARTS = ["frame", "dial", "hands", "motionWork", "countWheel", "lockingLever", "pinWheel", "fly", "hammer", "bell", "glassCover"] as const;

export const exhibit = defineExhibit<CountWheelClockModel>({
  id: "E06",
  parts: PARTS,
  readouts: [
    { key: "hour", unit: "count" },
    { key: "currentBlows", unit: "count" },
    { key: "lastStrikeBlows", unit: "count" },
    { key: "blowsDue", unit: "count" },
    { key: "countWheelPosition", unit: "count" },
    { key: "handRatio", unit: "ratio" },
  ],
  createModel,
  controls: (m) => [
    { id: "clockRate", kind: "slider", min: RATE_MIN, max: RATE_MAX, step: 10, unit: "ratio", get: () => m.clockRate, set: (v) => (m.clockRate = v) },
    { id: "advanceHour", kind: "button", run: () => m.advanceHour() },
  ],
  createView,
});
