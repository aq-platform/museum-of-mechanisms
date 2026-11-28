import { isExhibitId } from "../catalog";
import type { ExhibitDefinition, ExhibitModel, ExhibitSpec } from "./types";

/** Builds the definition an exhibit's `index.ts` exports as `exhibit`. */
export function defineExhibit<M extends ExhibitModel>(spec: ExhibitSpec<M>): ExhibitDefinition {
  if (!isExhibitId(spec.id)) throw new Error(`"${spec.id}" is not an exhibit id`);
  return {
    id: spec.id,
    parts: spec.parts,
    readouts: spec.readouts,
    ...(spec.showpiece === undefined ? {} : { showpiece: spec.showpiece }),
    create(rng) {
      const model = spec.createModel(rng);
      return {
        model,
        controls: spec.controls(model),
        createView: (ctx) => spec.createView(ctx, model),
      };
    },
  };
}
