import type { AppContext, System } from "../core/boot";
import { ExhibitController } from "../exhibits/controller";
import { collectExhibits } from "../exhibits/discover";
import { ExhibitHost } from "../exhibits/host";

const modules = import.meta.glob("../exhibits/*/index.ts", { eager: true });

/** Builds every exhibit found in src/exhibits/, puts it on its plinth, and runs its panel and part hover. */
export const system: System = {
  name: "exhibits",
  order: 10,
  init(ctx: AppContext) {
    const hosts: ExhibitHost[] = [];
    for (const definition of collectExhibits(modules)) {
      try {
        hosts.push(new ExhibitHost(ctx, definition));
      } catch (error) {
        // One broken exhibit must not stop the museum: it stays unbuilt and is reported as not operating.
        console.error(`${definition.id} could not be built:`, error);
      }
    }
    const controller = new ExhibitController(ctx, hosts, ctx.view.renderer.domElement);
    ctx.frames.on(({ frame }) => {
      controller.update(frame);
    });
  },
};
