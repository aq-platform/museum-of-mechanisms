import type { System } from "../core/boot";
import { MarbleMachine } from "../marble/machine";
import { loadRapier } from "../marble/rapier";
import type { StageModule } from "../marble/types";

/** Every stage directory `src/marble/stages/Mxx-name/` exports its definition from its `index.ts`. */
const stageModules = import.meta.glob<StageModule>("../marble/stages/*/index.ts", { eager: true });

export const system: System = {
  name: "marble",
  async init(ctx) {
    const rapier = await loadRapier();
    new MarbleMachine(ctx, rapier, Object.values(stageModules).map((m) => m.stage));
  },
};
