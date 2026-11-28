import { isExhibitId, isStageId } from "../catalog";
import { Emitter } from "./emitter";
import type { Params } from "./params";

export type ModeName = "free" | "tour" | "inspect";

export interface ModeState {
  readonly name: ModeName;
  /** The inspected exhibit or stage id in Inspect mode; null otherwise. */
  readonly target: string | null;
}

/** The current mode: Free roam, Guided tour or Inspect. */
export class ModeStore {
  private current: ModeState;
  readonly changes = new Emitter<ModeState>();

  constructor(initial: ModeState = { name: "free", target: null }) {
    this.current = initial;
  }

  get state(): ModeState {
    return this.current;
  }

  free(): void {
    this.set({ name: "free", target: null });
  }

  tour(): void {
    this.set({ name: "tour", target: null });
  }

  inspect(id: string): void {
    if (!isExhibitId(id) && !isStageId(id)) throw new Error(`Cannot inspect unknown item "${id}"`);
    this.set({ name: "inspect", target: id });
  }

  private set(next: ModeState): void {
    this.current = next;
    this.changes.emit(next);
  }
}

/** The mode a page load starts in. A tour wins over an exhibit, which wins over a stage. */
export function initialMode(params: Params): ModeState {
  if (params.tour) return { name: "tour", target: null };
  if (params.exhibit !== null) return { name: "inspect", target: params.exhibit };
  if (params.stage !== null) return { name: "inspect", target: params.stage };
  return { name: "free", target: null };
}
