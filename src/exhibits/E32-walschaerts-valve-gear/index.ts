import { defineExhibit } from "../define";
import { CUTOFF_MAX, CUTOFF_MIN, REGULATOR_MIN, createModel } from "./model";
import type { ValveGearModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<ValveGearModel>({
  id: "E32",
  parts: [
    "boiler",
    "track",
    "drivingWheels",
    "mainRod",
    "couplingRod",
    "crosshead",
    "cylinder",
    "steamChest",
    "valveRod",
    "combinationLever",
    "radiusRod",
    "expansionLink",
    "eccentricRod",
    "reverser",
  ],
  readouts: [
    { key: "travelSpeed", unit: "speed" },
    { key: "wheelSpeed", unit: "angularSpeed" },
    { key: "measuredCutoff", unit: "none" },
    { key: "exhaustBeats", unit: "count" },
  ],
  // Each part moves along its own axis so the gear lays itself out in order; the left side is a mirror image, so x is outward.
  showpiece: {
    exploded: {
      boiler: [0, 0.55, 0],
      track: [0, 0, 0],
      drivingWheels: [0.38, 0, 0],
      mainRod: [0.1, -0.25, 0],
      couplingRod: [0.22, 0.28, 0],
      crosshead: [0.05, -0.3, 0.45],
      cylinder: [0.3, 0, 0.7],
      steamChest: [0.3, 0.6, 0.7],
      valveRod: [0.4, 0.85, 0.3],
      combinationLever: [0.35, 0.5, 0.15],
      radiusRod: [0.3, 0.35, 0],
      expansionLink: [0.35, 0.55, -0.4],
      eccentricRod: [0.4, 0.2, -0.2],
      reverser: [0, 0.35, -0.6],
    },
    steps: [
      ["cylinder", "crosshead", "mainRod", "drivingWheels"],
      ["eccentricRod", "expansionLink"],
      ["reverser", "radiusRod", "combinationLever", "valveRod", "steamChest"],
    ],
  },
  createModel,
  controls: (m) => [
    { id: "reverser", kind: "select", options: ["forward", "reverse"], get: () => (m.reverse ? "reverse" : "forward"), set: (v) => (m.reverse = v === "reverse") },
    {
      id: "cutoff",
      kind: "slider",
      min: CUTOFF_MIN * 100,
      max: CUTOFF_MAX * 100,
      step: 1,
      unit: "none",
      get: () => m.cutoff * 100,
      set: (v) => (m.cutoff = v / 100),
    },
    {
      id: "regulator",
      kind: "slider",
      min: REGULATOR_MIN * 100,
      max: 100,
      step: 1,
      unit: "none",
      get: () => m.regulator * 100,
      set: (v) => (m.regulator = v / 100),
    },
  ],
  createView,
});
