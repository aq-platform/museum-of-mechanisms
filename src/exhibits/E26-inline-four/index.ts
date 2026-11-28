import { defineExhibit } from "../define";
import { ADVANCE_MAX, SPEED_MAX, SPEED_MIN, createModel } from "./model";
import type { InlineFourModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<InlineFourModel>({
  id: "E26",
  parts: [
    "crankshaft",
    "flywheel",
    "connectingRods",
    "pistons",
    "cylinderBlock",
    "crankcase",
    "camshaft",
    "timingChain",
    "intakeValves",
    "exhaustValves",
    "valveCover",
    "sparkPlugs",
    "distributor",
    "strokeBoards",
  ],
  readouts: [
    { key: "crankSpeed", unit: "angularSpeed" },
    { key: "camSpeed", unit: "angularSpeed" },
    { key: "camToCrankRatio", unit: "ratio" },
    { key: "sparkCount", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "crankSpeed", kind: "slider", min: SPEED_MIN, max: SPEED_MAX, step: 0.5, unit: "angularSpeed", get: () => m.crankSpeed, set: (v) => (m.crankSpeed = v) },
    { id: "sparkAdvance", kind: "slider", min: 0, max: ADVANCE_MAX, step: 0.01, unit: "angle", get: () => m.sparkAdvance, set: (v) => (m.sparkAdvance = v) },
  ],
  createView,
});
