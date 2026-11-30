import { defineExhibit } from "../define";
import { createModel, INPUT_SPEED_MAX, INPUT_SPEED_MIN, MEMBERS } from "./model";
import type { Member, PlanetaryModel } from "./model";
import { createView } from "./view";

export const PARTS = ["sunGear", "planetGears", "ringGear", "carrier", "brake", "frame", "casing", "pitchCircles"] as const;

export const exhibit = defineExhibit<PlanetaryModel>({
  id: "E10",
  parts: PARTS,
  readouts: [
    { key: "sunSpeed", unit: "angularSpeed" },
    { key: "ringSpeed", unit: "angularSpeed" },
    { key: "carrierSpeed", unit: "angularSpeed" },
    { key: "planetSpin", unit: "angularSpeed" },
    { key: "ratio", unit: "ratio" },
  ],
  createModel,
  controls: (m) => [
    { id: "locked", kind: "select", options: MEMBERS, get: () => m.locked, set: (v) => m.setLocked(v as Member) },
    { id: "swap", kind: "toggle", get: () => m.swapped, set: (v) => m.setSwapped(v) },
    {
      id: "inputSpeed",
      kind: "slider",
      min: INPUT_SPEED_MIN,
      max: INPUT_SPEED_MAX,
      step: 0.5,
      unit: "angularSpeed",
      get: () => m.inputSpeed,
      set: (v) => (m.inputSpeed = v),
    },
  ],
  createView,
});
