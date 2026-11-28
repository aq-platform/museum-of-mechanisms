import { defineExhibit } from "../define";
import { BODIES, LENGTH_MAX, LENGTH_MIN, createModel } from "./model";
import type { Body, EscapementModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<EscapementModel>({
  id: "E01",
  parts: ["pendulum", "bob", "anchor", "escapeWheel", "case", "pallets"],
  readouts: [
    { key: "length", unit: "length" },
    { key: "period", unit: "time" },
    { key: "theoreticalPeriod", unit: "time" },
    { key: "teethAdvanced", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "length", kind: "slider", min: LENGTH_MIN, max: LENGTH_MAX, step: 0.01, unit: "length", get: () => m.length, set: (v) => (m.length = v) },
    {
      id: "body",
      kind: "select",
      options: BODIES,
      get: () => m.body,
      set: (v) => (m.body = BODIES.find((b): b is Body => b === v) ?? "earth"),
    },
  ],
  createView,
});
