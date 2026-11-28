import { defineExhibit } from "../define";
import { POSITIONS, createModel, ENGINE_MAX, ENGINE_MIN } from "./model";
import type { GearboxModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<GearboxModel>({
  id: "E15",
  parts: [
    "inputShaft",
    "countershaft",
    "outputShaft",
    "firstGear",
    "secondGear",
    "thirdGear",
    "fourthGear",
    "fifthGear",
    "reverseGear",
    "reverseIdler",
    "synchro12",
    "synchro34",
    "synchro5R",
    "shifter",
    "casing",
    "baseplate",
  ],
  readouts: [
    { key: "inputSpeed", unit: "angularSpeed" },
    { key: "outputSpeed", unit: "angularSpeed" },
    { key: "outputRatio", unit: "ratio" },
    { key: "syncSlip", unit: "angularSpeed" },
  ],
  showpiece: {
    exploded: {
      inputShaft: [0, 0.35, -0.6],
      countershaft: [0.85, 0, 0],
      outputShaft: [0, 0.35, 0],
      firstGear: [0, 0.35, -0.5],
      secondGear: [0, 0.35, -0.26],
      thirdGear: [0, 0.35, -0.12],
      fourthGear: [0, 0.35, 0.12],
      fifthGear: [0, 0.35, 0.28],
      reverseGear: [0, 0.35, 0.52],
      reverseIdler: [0.6, 0.2, 0.3],
      synchro12: [0, 0.35, -0.38],
      synchro34: [0, 0.35, 0],
      synchro5R: [0, 0.35, 0.4],
      shifter: [0, 1.05, 0],
      casing: [0, 1.55, 0],
      baseplate: [0, 0, 0],
    },
    steps: [
      ["inputShaft", "countershaft"],
      ["shifter", "synchro12", "synchro34", "synchro5R"],
      ["outputShaft", "firstGear", "secondGear", "thirdGear", "fourthGear", "fifthGear", "reverseGear"],
    ],
  },
  createModel,
  controls: (m) => [
    { id: "shifter", kind: "select", options: POSITIONS, get: () => m.selected, set: (v) => (m.selected = v as GearboxModel["selected"]) },
    { id: "engineSpeed", kind: "slider", min: ENGINE_MIN, max: ENGINE_MAX, step: 1, unit: "angularSpeed", get: () => m.engineSpeed, set: (v) => (m.engineSpeed = v) },
  ],
  createView,
});
