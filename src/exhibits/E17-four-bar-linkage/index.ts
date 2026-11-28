import { defineExhibit } from "../define";
import { createModel } from "./model";
import type { FourBarModel } from "./model";
import { createView } from "./view";

export const PARTS = ["frame", "crank", "coupler", "rocker", "pen", "curve", "classPlate", "reachRings"] as const;

const LENGTH = { min: 0.25, max: 1, step: 0.01, unit: "length" } as const;

export const exhibit = defineExhibit<FourBarModel>({
  id: "E17",
  parts: PARTS,
  readouts: [
    { key: "inputAngle", unit: "angle" },
    { key: "outputAngle", unit: "angle" },
    { key: "transmissionAngle", unit: "angle" },
    { key: "lengthMargin", unit: "length" },
    { key: "traceCoverage", unit: "ratio" },
  ],
  createModel,
  controls: (m) => [
    { id: "groundLength", kind: "slider", ...LENGTH, get: () => m.requested.d, set: (v) => m.setLength("d", v) },
    { id: "crankLength", kind: "slider", ...LENGTH, get: () => m.requested.a, set: (v) => m.setLength("a", v) },
    { id: "couplerLength", kind: "slider", ...LENGTH, get: () => m.requested.b, set: (v) => m.setLength("b", v) },
    { id: "rockerLength", kind: "slider", ...LENGTH, get: () => m.requested.c, set: (v) => m.setLength("c", v) },
    { id: "penAlong", kind: "slider", min: -0.5, max: 1, step: 0.01, unit: "length", get: () => m.pen.p, set: (v) => m.setPen("p", v) },
    { id: "penAcross", kind: "slider", min: -0.6, max: 0.6, step: 0.01, unit: "length", get: () => m.pen.q, set: (v) => m.setPen("q", v) },
    { id: "motorSpeed", kind: "slider", min: 0.5, max: 4, step: 0.1, unit: "angularSpeed", get: () => m.motorSpeed, set: (v) => (m.motorSpeed = v) },
  ],
  createView,
});
