import type { AppContext, System } from "../core/boot";
import { Directory } from "../interface/directory";
import { InspectView } from "../interface/inspect";
import { Minimap } from "../interface/minimap";
import { createWalker } from "../interface/walk";

/**
 * The visitor's way around: Inspect (focus, orbit, Escape to leave), the minimap that walks to any of the 70 items, and the
 * lobby directory board. It starts after the exhibits and the marble machine have registered, and reads the registry live,
 * so an item built later simply shows up.
 */
export const system: System = {
  name: "interface",
  order: 20,
  init(ctx: AppContext) {
    const walker = createWalker(ctx);
    const inspect = new InspectView(ctx, ctx.view.renderer.domElement, () => {
      ctx.mode.free();
    });
    const minimap = new Minimap(ctx, walker);
    const directory = new Directory(ctx, walker);

    // Escape leaves Inspect, and hands a tour to the visitor, who stands where the camera is.
    ctx.shortcuts.bind("Escape", {
      down: () => {
        if (ctx.mode.state.name !== "free") ctx.mode.free();
      },
    });

    ctx.frames.on(({ dt, frame }) => {
      inspect.update(dt, frame);
      minimap.setShown(ctx.mode.state.name !== "tour");
      minimap.update(frame);
      directory.update(frame);
    });
  },
};
