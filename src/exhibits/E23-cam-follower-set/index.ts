import { defineExhibit } from "../define";
import { createModel, ECCENTRICITY_MAX, ECCENTRICITY_MIN, SPEED_MAX, SPEED_MIN } from "./model";
import type { CamSetModel } from "./model";
import { createView } from "./view";

export const PARTS = ["frame", "camshaft", "eccentricCam", "snailCam", "heartCam", "dwellCam", "followers", "returnSprings", "diagrams", "baseCircles"] as const;

export const exhibit = defineExhibit<CamSetModel>({
  id: "E23",
  parts: PARTS,
  readouts: [
    { key: "camAngle", unit: "angle" },
    { key: "eccentricLift", unit: "length" },
    { key: "snailLift", unit: "length" },
    { key: "heartLift", unit: "length" },
    { key: "dwellLift", unit: "length" },
    { key: "maxLiftError", unit: "length" },
  ],
  createModel,
  controls: (m) => [
    { id: "camSpeed", kind: "slider", min: SPEED_MIN, max: SPEED_MAX, step: 0.1, unit: "angularSpeed", get: () => m.speed, set: (v) => (m.speed = v) },
    { id: "eccentricity", kind: "slider", min: ECCENTRICITY_MIN, max: ECCENTRICITY_MAX, step: 0.005, unit: "length", get: () => m.eccentricity, set: (v) => m.setEccentricity(v) },
  ],
  createView,
});
