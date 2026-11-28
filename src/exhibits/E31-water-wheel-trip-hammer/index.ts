import { defineExhibit } from "../define";
import { GATE, HAMMER_MASS, LOBES } from "./geometry";
import { createModel } from "./model";
import type { WheelModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<WheelModel>({
  id: "E31",
  parts: ["wheel", "buckets", "axle", "camDrum", "helve", "hammerHead", "anvil", "flume", "gate", "upperTank", "tailRace", "water", "returnPipe", "frame"],
  readouts: [
    { key: "wheelSpeed", unit: "angularSpeed" },
    { key: "waterFlow", unit: "flow" },
    { key: "strikeRate", unit: "frequency" },
    { key: "strikesPerTurn", unit: "none" },
  ],
  createModel,
  controls: (m) => [
    { id: "gate", kind: "slider", min: GATE.min, max: GATE.max, step: 0.05, unit: "none", get: () => m.gate, set: (v) => (m.gate = v) },
    { id: "lobes", kind: "slider", min: LOBES.min, max: LOBES.max, step: 1, unit: "count", get: () => m.lobes, set: (v) => (m.lobes = v) },
    { id: "hammerMass", kind: "slider", min: HAMMER_MASS.min, max: HAMMER_MASS.max, step: 0.5, unit: "mass", get: () => m.hammerMass, set: (v) => (m.hammerMass = v) },
  ],
  createView,
});
