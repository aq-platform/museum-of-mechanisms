import { defineExhibit } from "../define";
import { createModel, SPEED_MAX, SPEED_MIN, TEETH_MAX, TEETH_MIN } from "./model";
import type { GearId, SpurTrainModel } from "./model";
import { createView } from "./view";

const teethControl = (id: string, gear: GearId, m: SpurTrainModel) =>
  ({
    id,
    kind: "slider",
    min: TEETH_MIN,
    max: TEETH_MAX,
    step: 1,
    unit: "count",
    get: () => m.teeth[gear],
    set: (v: number) => m.setTeeth(gear, v),
  }) as const;

export const exhibit = defineExhibit<SpurTrainModel>({
  id: "E09",
  parts: ["inputGear", "middleGear", "middlePinion", "outputGear", "countershaft", "frame", "casing", "pitchCircles"],
  readouts: [
    { key: "speedRatio", unit: "ratio" },
    { key: "outputSpeed", unit: "angularSpeed" },
    { key: "pitchLineSpeed", unit: "speed" },
    { key: "centreDistanceAB", unit: "length" },
    { key: "centreDistanceCD", unit: "length" },
    { key: "toothOverlaps", unit: "count" },
  ],
  createModel,
  controls: (m) => [
    teethControl("teethA", "a", m),
    teethControl("teethB", "b", m),
    teethControl("teethC", "c", m),
    teethControl("teethD", "d", m),
    { id: "inputSpeed", kind: "slider", min: SPEED_MIN, max: SPEED_MAX, step: 0.5, unit: "angularSpeed", get: () => m.inputSpeed, set: (v) => (m.inputSpeed = v) },
  ],
  createView,
});
