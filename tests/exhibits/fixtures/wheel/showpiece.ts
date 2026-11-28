import type { ExhibitDefinition, ShowpieceSpec } from "../../../../src/exhibits/types";
import { wheel } from "./index";
import * as base from "./strings";

/** The wheel's exploded view: the spinning parts slide along the axle, the others lift or sink. */
export const SHOWPIECE: ShowpieceSpec = {
  exploded: {
    wheel: [0, 0, 0.5],
    spoke: [0, 0, 0.9],
    axle: [0, 0, -0.5],
    pointer: [0, 0.6, 0],
    casing: [0, 0.7, 0],
    innerGear: [0, 0, -0.9],
  },
  steps: [["wheel", "spoke"], ["axle", "pointer"], ["casing", "innerGear"]],
};

/** The test wheel standing in for a showpiece: it takes E36's plinth, whose exploded box is 3 m. */
export const wheelShowpiece: ExhibitDefinition = { ...wheel, id: "E36", showpiece: SHOWPIECE };

export const en = {
  ...base.en,
  "step.1": "The wheel and its spoke turn together.",
  "step.2": "The axle carries the pointer.",
  "step.3": "The glass case hides the small gear.",
};

export const es: Record<keyof typeof en, string> = {
  ...base.es,
  "step.1": "La rueda y su radio giran juntos.",
  "step.2": "El eje sostiene el puntero.",
  "step.3": "La vitrina oculta el pequeño engranaje.",
};
