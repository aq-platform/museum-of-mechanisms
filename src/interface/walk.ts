import type { Runtime } from "../core/runtime";
import { MACHINE, plinthOf } from "../layout";
import { stageStation } from "./stations";

/** A walk that has to wait this long (real seconds) for the visitor to land is dropped. */
const LANDING_PATIENCE = 3;

/** What the minimap and the directory need to send the visitor to an item (R09). */
export interface Walker {
  /** Walks to exhibit or stage `id`, leaving Inspect or the tour first. False for an unknown id. */
  go(id: string): boolean;
  /** The item a walk is still waiting to start for, or null. */
  readonly pending: string | null;
}

/** The point a stage is looked at from: the middle of its volume once built, otherwise the middle of the machine. */
function lookAt(rt: Pick<Runtime, "registry">, id: string): { x: number; z: number } {
  const bounds = rt.registry.list().find((m) => m.id === id)?.bounds;
  return bounds === undefined ? { x: MACHINE.x, z: MACHINE.z } : { x: bounds.center.x, z: bounds.center.z };
}

/**
 * Walks the visitor to an item through `Visitor.walkTo`. From Inspect or the tour the museum first goes back to Free
 * roam, where the visitor lands from the camera's pose; the walk then begins on the first frame it is standing.
 */
export function createWalker(rt: Pick<Runtime, "visitor" | "registry" | "mode" | "frames" | "sim">): Walker {
  let pending: string | null = null;
  let waited = 0;

  const start = (id: string): boolean => {
    if (plinthOf(id) !== undefined) return rt.visitor.walkToExhibit(id);
    const station = stageStation(id);
    return station !== undefined && rt.visitor.walkTo(station, { face: lookAt(rt, id) });
  };

  rt.frames.on(({ dt }) => {
    if (pending === null) return;
    waited += dt;
    if (rt.visitor.grounded) {
      const id = pending;
      pending = null;
      start(id);
    } else if (waited > LANDING_PATIENCE) {
      pending = null;
    }
  });
  rt.sim.resets.on(() => {
    pending = null;
  });

  return {
    go(id) {
      if (plinthOf(id) === undefined && stageStation(id) === undefined) return false;
      pending = null;
      if (rt.mode.state.name !== "free") {
        rt.mode.free();
        pending = id;
        waited = 0;
        return true;
      }
      if (rt.visitor.grounded) return start(id);
      pending = id;
      waited = 0;
      return true;
    },
    get pending() {
      return pending;
    },
  };
}
