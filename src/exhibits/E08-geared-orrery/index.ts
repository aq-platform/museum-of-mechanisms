import { defineExhibit } from "../define";
import { FOCUS_DEFAULT, YEAR_MAX, YEAR_MIN, createModel } from "./model";
import type { OrreryModel } from "./model";
import { PLANET_IDS } from "./train";
import type { PlanetId } from "./train";
import { createView } from "./view";

export const exhibit = defineExhibit<OrreryModel>({
  id: "E08",
  parts: ["base", "mainShaft", "counterShafts", "planetTubes", "case", "sun", "earth", "mercury", "venus", "mars", "jupiter", "saturn"],
  readouts: [
    { key: "yearSeconds", unit: "time" },
    { key: "earthTurns", unit: "ratio" },
    { key: "focusPeriodRatio", unit: "ratio" },
    { key: "focusRealRatio", unit: "ratio" },
    { key: "focusRatioError", unit: "none" },
    { key: "worstRatioError", unit: "none" },
    { key: "focusPeriod", unit: "time" },
  ],
  createModel,
  controls: (m) => [
    { id: "year", kind: "slider", min: YEAR_MIN, max: YEAR_MAX, step: 0.5, unit: "time", get: () => m.yearSeconds, set: (v) => (m.yearSeconds = v) },
    { id: "reverse", kind: "toggle", get: () => m.reversed, set: (v) => (m.reversed = v) },
    {
      id: "focus",
      kind: "select",
      options: PLANET_IDS,
      get: () => m.focus,
      set: (v) => (m.focus = PLANET_IDS.find((p): p is PlanetId => p === v) ?? FOCUS_DEFAULT),
    },
  ],
  showpiece: {
    exploded: {
      base: [0, 0, 0],
      case: [0, 0.9, 0],
      mainShaft: [-0.5, 0.1, 0],
      counterShafts: [0.5, 0, 0.5],
      planetTubes: [0.5, 0.1, -0.5],
      sun: [0, 0.9, 0],
      earth: [0, 0.6, 0],
      venus: [0, 0.5, 0],
      mercury: [0, 0.4, 0],
      mars: [0, 0.3, 0],
      jupiter: [0, 0.2, 0],
      saturn: [0, 0.1, 0],
    },
    steps: [["mainShaft", "earth"], ["counterShafts", "planetTubes"], ["mercury", "venus", "mars", "jupiter", "saturn"]],
  },
  createView,
});
