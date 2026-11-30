import { EXHIBITS, STAGES, isExhibitId, isStageId } from "../catalog";
import { Emitter } from "../core/emitter";
import type { ModeState, ModeStore } from "../core/mode";

export const PASSPORT_KEY = "museum-of-mechanisms.passport";
export const PASSPORT_TOTAL = EXHIBITS.length + STAGES.length;

/** The part of `Storage` the passport uses, so tests can pass a plain object. */
export interface PassportStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const ORDER: readonly string[] = [...EXHIBITS.map((e) => e.id), ...STAGES.map((s) => s.id)];

/**
 * Which of the 70 items the visitor has inspected (R12). Saved on every change and read back on creation, so it
 * survives a reload. Storage that is missing, full or holds something else is treated as an empty passport.
 */
export class Passport {
  private readonly seen = new Set<string>();
  readonly changes = new Emitter<void>();

  constructor(private readonly storage: PassportStorage | null) {
    for (const id of this.load()) this.seen.add(id);
  }

  has(id: string): boolean {
    return this.seen.has(id);
  }

  get count(): number {
    return this.seen.size;
  }

  /** The inspected ids in catalog order. */
  list(): string[] {
    return ORDER.filter((id) => this.seen.has(id));
  }

  /** Stamps an exhibit or stage. Unknown ids are ignored. */
  record(id: string): void {
    if ((!isExhibitId(id) && !isStageId(id)) || this.seen.has(id)) return;
    this.seen.add(id);
    this.save();
    this.changes.emit();
  }

  clear(): void {
    if (this.seen.size === 0) return;
    this.seen.clear();
    try {
      this.storage?.removeItem(PASSPORT_KEY);
    } catch {
      // Storage may be unavailable; the passport still clears for this visit.
    }
    this.changes.emit();
  }

  private load(): string[] {
    try {
      const raw = this.storage?.getItem(PASSPORT_KEY);
      if (raw === null || raw === undefined) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string" && (isExhibitId(x) || isStageId(x))) : [];
    } catch {
      return [];
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(PASSPORT_KEY, JSON.stringify(this.list()));
    } catch {
      // Storage may be unavailable or full; the passport still works for this visit.
    }
  }
}

/** Stamps the passport whenever Inspect starts on an exhibit or stage, including a page that loads straight into Inspect. */
export function trackInspections(mode: ModeStore, passport: Passport): () => void {
  const stamp = (state: ModeState): void => {
    if (state.name === "inspect" && state.target !== null) passport.record(state.target);
  };
  stamp(mode.state);
  return mode.changes.on(stamp);
}
