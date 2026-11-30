import { defineExhibit } from "../define";
import { MOTOR_RANGE, RATIO_RANGE, SIDE_RANGE, STROKE_RANGE, createModel } from "./model";
import type { StraightLineModel } from "./model";
import { createView } from "./view";

export const PARTS = ["frame", "crank", "rhombus", "inversorPen", "wattRockers", "wattCoupler", "wattPen", "deviationPlot"] as const;

export const exhibit = defineExhibit<StraightLineModel>({
  id: "E18",
  parts: PARTS,
  readouts: [
    { key: "peaucellierTravel", unit: "length" },
    { key: "peaucellierDeviation", unit: "length" },
    { key: "wattTravel", unit: "length" },
    { key: "wattDeviation", unit: "length" },
    { key: "driveAngle", unit: "angle" },
  ],
  createModel,
  controls: (m) => [
    { id: "rhombusSide", kind: "slider", ...SIDE_RANGE, step: 0.01, unit: "length", get: () => m.rhombusSide, set: (v) => m.setRhombusSide(v) },
    { id: "strokeHalf", kind: "slider", ...STROKE_RANGE, step: 0.01, unit: "length", get: () => m.strokeHalf, set: (v) => m.setStrokeHalf(v) },
    { id: "rockerRatio", kind: "slider", ...RATIO_RANGE, step: 0.01, unit: "ratio", get: () => m.rockerRatio, set: (v) => m.setRockerRatio(v) },
    { id: "motorSpeed", kind: "slider", ...MOTOR_RANGE, step: 0.1, unit: "angularSpeed", get: () => m.motorSpeed, set: (v) => (m.motorSpeed = v) },
  ],
  createView,
});
