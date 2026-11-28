import { Emitter } from "./emitter";

interface Work {
  readonly label: string;
  done: boolean;
}

/** Tracks load work so the loading screen (R18) can show progress. */
export class Loading {
  private readonly work: Work[] = [];
  readonly changes = new Emitter<void>();

  /** Registers a piece of work; call the returned function when it is done. */
  begin(label: string): () => void {
    const item: Work = { label, done: false };
    this.work.push(item);
    this.changes.emit();
    return () => {
      if (item.done) return;
      item.done = true;
      this.changes.emit();
    };
  }

  /** 0-1. 1 when nothing is outstanding. */
  get progress(): number {
    if (this.work.length === 0) return 1;
    return this.work.filter((w) => w.done).length / this.work.length;
  }

  /** The label of the earliest piece of work still outstanding, else of the last one finished. */
  get current(): string {
    const open = this.work.find((w) => !w.done);
    return (open ?? this.work[this.work.length - 1])?.label ?? "";
  }
}
