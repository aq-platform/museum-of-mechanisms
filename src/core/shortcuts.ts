/** The keyboard shortcut registry (R11). The help overlay reads `list()`. */

export interface KeyHandler {
  down?(event: KeyEvent): void;
  up?(event: KeyEvent): void;
}

export interface ShortcutInfo {
  /** Normalised key: a lower-case letter or symbol, "Space", "Escape", "ArrowLeft" and so on. */
  readonly key: string;
  /** A key in src/strings/ui.ts. */
  readonly descriptionKey: string;
  readonly reserved: boolean;
}

export interface KeyEvent {
  readonly key: string;
  readonly repeat?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly target?: unknown;
  preventDefault?(): void;
}

/** Who is registering. Exhibits may not register global keys. */
export type ShortcutOwner = "system" | "exhibit";

/** Keys the museum reserves. Each is bound by the system that implements it, using `bind`. */
export const RESERVED_SHORTCUTS: readonly Omit<ShortcutInfo, "reserved">[] = [
  { key: "w", descriptionKey: "shortcut.forward" },
  { key: "a", descriptionKey: "shortcut.left" },
  { key: "s", descriptionKey: "shortcut.back" },
  { key: "d", descriptionKey: "shortcut.right" },
  { key: "p", descriptionKey: "shortcut.screenshot" },
  { key: "f", descriptionKey: "shortcut.fps" },
  { key: "?", descriptionKey: "shortcut.help" },
  { key: "Escape", descriptionKey: "shortcut.escape" },
  { key: "Space", descriptionKey: "shortcut.tourPause" },
  { key: "ArrowLeft", descriptionKey: "shortcut.tourPrevious" },
  { key: "ArrowRight", descriptionKey: "shortcut.tourNext" },
  { key: "1", descriptionKey: "shortcut.tourSpeed1" },
  { key: "2", descriptionKey: "shortcut.tourSpeed2" },
  { key: "4", descriptionKey: "shortcut.tourSpeed4" },
];

export function normalizeKey(key: string): string {
  if (key === " " || key === "Spacebar") return "Space";
  return key.length === 1 ? key.toLowerCase() : key;
}

function isEditable(target: unknown): boolean {
  const t = target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  if (t === null || t === undefined) return false;
  return t.isContentEditable === true || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT";
}

/** A focused button or link activates on Space or Enter, so those keys are not shortcuts there. */
function activatesOnKey(target: unknown, key: string): boolean {
  const t = target as { tagName?: string } | null | undefined;
  return (key === "Space" || key === "Enter") && (t?.tagName === "BUTTON" || t?.tagName === "A");
}

interface Slot {
  readonly info: ShortcutInfo;
  handler: KeyHandler | null;
}

export class Shortcuts {
  private readonly slots = new Map<string, Slot>();

  constructor() {
    for (const r of RESERVED_SHORTCUTS) this.slots.set(r.key, { info: { ...r, reserved: true }, handler: null });
  }

  /** Registers a new global key. Reserved and taken keys are refused, and exhibits may not register at all. */
  register(spec: { key: string; descriptionKey: string; owner: ShortcutOwner } & KeyHandler): void {
    if (spec.owner === "exhibit") throw new Error("Exhibits may not register global keys");
    const key = normalizeKey(spec.key);
    if (this.slots.has(key)) throw new Error(`Key "${key}" is reserved or already registered`);
    this.slots.set(key, {
      info: { key, descriptionKey: spec.descriptionKey, reserved: false },
      handler: { down: spec.down, up: spec.up },
    });
  }

  /** Attaches the handler for a reserved key. Each reserved key is bound once. */
  bind(key: string, handler: KeyHandler): void {
    const slot = this.slots.get(normalizeKey(key));
    if (slot === undefined || !slot.info.reserved) throw new Error(`"${key}" is not a reserved key`);
    if (slot.handler !== null) throw new Error(`Reserved key "${key}" is already bound`);
    slot.handler = handler;
  }

  /** Every reserved and registered key, reserved first, for the help overlay. */
  list(): readonly ShortcutInfo[] {
    return [...this.slots.values()].map((s) => s.info);
  }

  /** Dispatches a key event. Returns true when a handler took it. Typing in a text field only passes Escape. */
  dispatch(event: KeyEvent, phase: "down" | "up"): boolean {
    if (event.ctrlKey === true || event.metaKey === true || event.altKey === true) return false;
    const key = normalizeKey(event.key);
    if (isEditable(event.target) && key !== "Escape") return false;
    if (activatesOnKey(event.target, key)) return false;
    const handler = this.slots.get(key)?.handler;
    const fn = phase === "down" ? handler?.down : handler?.up;
    if (fn === undefined) return false;
    fn.call(handler, event);
    event.preventDefault?.();
    return true;
  }

  /** Listens for keydown and keyup on `target`. Returns the function that detaches. */
  attach(target: EventTarget): () => void {
    const down = (e: Event): void => {
      this.dispatch(e as KeyboardEvent, "down");
    };
    const up = (e: Event): void => {
      this.dispatch(e as KeyboardEvent, "up");
    };
    target.addEventListener("keydown", down);
    target.addEventListener("keyup", up);
    return () => {
      target.removeEventListener("keydown", down);
      target.removeEventListener("keyup", up);
    };
  }
}
