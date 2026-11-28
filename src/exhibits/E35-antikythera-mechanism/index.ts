import { defineExhibit } from "../define";
import { CRANK_MAX, CRANK_MIN, OFFSET_MAX, OFFSET_MIN, createModel } from "./model";
import type { AntikytheraModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<AntikytheraModel>({
  id: "E35",
  parts: ["base", "case", "frame", "dialPlate", "gearTrain", "pinSlot", "sunPointer", "moonPointer", "phaseBall", "metonicPointer", "sarosPointer", "crank"],
  readouts: [
    { key: "crankOmega", unit: "angularSpeed" },
    { key: "months", unit: "count" },
    { key: "metonicMonths", unit: "count" },
    { key: "sarosMonths", unit: "count" },
    { key: "moonOmega", unit: "angularSpeed" },
    { key: "moonSpeedVariation", unit: "ratio" },
  ],
  showpiece: {
    exploded: {
      base: [0, 0, 0],
      case: [0, 0.8, 0],
      frame: [0, 0, -0.8],
      dialPlate: [0, 0, 0.45],
      gearTrain: [0, 0, -0.25],
      pinSlot: [0, 0, -0.5],
      sunPointer: [0, 0, 0.65],
      moonPointer: [0, 0, 0.8],
      phaseBall: [0, 0, 0.95],
      metonicPointer: [0, 0, 0.65],
      sarosPointer: [0, 0, 0.65],
      crank: [-0.5, 0, -0.6],
    },
    steps: [
      ["crank", "gearTrain", "sunPointer"],
      ["pinSlot", "moonPointer", "phaseBall"],
      ["dialPlate", "metonicPointer", "sarosPointer"],
    ],
  },
  createModel,
  controls: (m) => [
    { id: "crank", kind: "slider", min: CRANK_MIN, max: CRANK_MAX, step: 0.5, unit: "angularSpeed", get: () => m.crankOmega, set: (v) => (m.crankOmega = v) },
    { id: "pinOffset", kind: "slider", min: OFFSET_MIN, max: OFFSET_MAX, step: 0.01, unit: "ratio", get: () => m.pinOffset, set: (v) => (m.pinOffset = v) },
  ],
  createView,
});
