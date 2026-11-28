import { Emitter } from "./emitter";

/** Tracks load work so the loading screen (R18) can show progress. */
export class Loading {
  private started = 0;
  private finished = 0;
  private label = "";
  readonly changes = new Emitter<void>();

  /** Registers a piece of work; call the returned function when it is done. */
  begin(label: string): () => void {
    this.started++;
    this.label = label;
    this.changes.emit();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.finished++;
      this.changes.emit();
    };
  }

  /** 0-1. 1 when nothing is outstanding. */
  get progress(): number {
    return this.started === 0 ? 1 : this.finished / this.started;
  }

  /** The label of the most recently started piece of work. */
  get current(): string {
    return this.label;
  }
}
