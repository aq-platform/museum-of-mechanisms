import { defineExhibit } from "../define";
import { ADDEND, createModel, ENTRY_SPEED, CAPACITY } from "./model";
import type { PascalineModel } from "./model";
import { createView } from "./view";

export const PARTS = ["inputDials", "digitDrums", "carryPins", "sautoirs", "case", "frame"] as const;

export const exhibit = defineExhibit<PascalineModel>({
  id: "E33",
  parts: PARTS,
  readouts: [
    { key: "value", unit: "count" },
    { key: "addend", unit: "count" },
    { key: "additions", unit: "count" },
    { key: "carries", unit: "count" },
    { key: "lastRolledWheels", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "addend", kind: "number", min: ADDEND.min, max: ADDEND.max, step: 1, unit: "none", get: () => m.addend, set: (v) => (m.addend = v) },
    { id: "add", kind: "button", run: () => m.add() },
    { id: "autoAdd", kind: "toggle", get: () => m.autoAdd, set: (v) => (m.autoAdd = v) },
    { id: "entrySpeed", kind: "slider", min: ENTRY_SPEED.min, max: ENTRY_SPEED.max, step: 1, unit: "ratio", get: () => m.entrySpeed, set: (v) => (m.entrySpeed = v) },
    { id: "setNines", kind: "button", run: () => m.setWheels(CAPACITY - 1) },
    { id: "clearWheels", kind: "button", run: () => m.setWheels(0) },
  ],
  createView,
});
