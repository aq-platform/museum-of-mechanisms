import { defineExhibit } from "../../../../src/exhibits/define";
import { createModel } from "./model";
import type { WheelModel } from "./model";
import { createView } from "./view";

export const PARTS = ["wheel", "spoke", "axle", "pointer", "casing", "innerGear"] as const;

export const wheel = defineExhibit<WheelModel>({
  id: "E01",
  parts: PARTS,
  readouts: [
    { key: "angularSpeed", unit: "angularSpeed" },
    { key: "revolutions", unit: "ratio" },
    { key: "teethPassed", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    { id: "speed", kind: "slider", min: 0.5, max: 12, step: 0.5, unit: "angularSpeed", get: () => m.omega, set: (v) => (m.omega = v) },
    { id: "reverse", kind: "toggle", get: () => m.reversed, set: (v) => (m.reversed = v) },
    { id: "mode", kind: "select", options: ["smooth", "ratchet"], get: () => m.mode, set: (v) => (m.mode = v === "ratchet" ? "ratchet" : "smooth") },
    { id: "teeth", kind: "number", min: 6, max: 24, step: 1, unit: "count", get: () => m.teeth, set: (v) => (m.teeth = Math.round(v)) },
    { id: "kick", kind: "button", run: () => m.kick() },
    { id: "label", kind: "text", maxLength: 8, get: () => m.label, set: (v) => (m.label = v) },
    {
      id: "pins",
      kind: "grid",
      rows: 2,
      cols: 3,
      get: (r, c) => m.pins[r]?.[c] ?? false,
      set: (r, c, v) => {
        const row = m.pins[r];
        if (row !== undefined) row[c] = v;
      },
    },
    {
      id: "ink",
      kind: "pad",
      presets: [
        { id: "line", path: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }] },
        { id: "zigzag", path: [{ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.8 }, { x: 0.9, y: 0.2 }] },
      ],
      draw: (path) => (m.inkLength = path.length),
    },
  ],
  createView,
});
