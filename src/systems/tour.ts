import type { System } from "../core/boot";
import { DIRECTORY_BOARD } from "../layout";
import { TourController } from "../tour/controller";
import { TourUi } from "../tour/ui";

/** T00–T41, T73; starts after the menu, registries and Escape/free-roam handoff. */
export const system: System = {
  name: "tour",
  order: 30,
  init(ctx) {
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const controller = new TourController(ctx, reduced);
    new TourUi(ctx, controller);
    if (ctx.params.tour) {
      // Establish the opening view before the first rendered frame.
      ctx.camera.lookAt(DIRECTORY_BOARD.x, DIRECTORY_BOARD.centreY, DIRECTORY_BOARD.z);
      ctx.tour.startAt(0);
    }
  },
};
