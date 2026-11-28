import type { Vec3Like } from "../audio/types";

export interface MarbleInfo {
  readonly id: number;
  readonly position: Vec3Like;
  /** The stage the marble is in, "M01"-"M30", or null between stages. */
  readonly stage: string | null;
}

/** Implemented by the marble machine system. */
export interface MarbleSource {
  marbles(): readonly MarbleInfo[];
  lostCount(): number;
}

/** What `window.__museum.marble` reports. Until a machine attaches there are no marbles and none lost. */
export class MarbleState {
  private source: MarbleSource | null = null;

  attach(source: MarbleSource): void {
    if (this.source !== null) throw new Error("A marble machine is already attached");
    this.source = source;
  }

  marbles(): readonly MarbleInfo[] {
    return this.source?.marbles() ?? [];
  }

  lostCount(): number {
    return this.source?.lostCount() ?? 0;
  }
}
