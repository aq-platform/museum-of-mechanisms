import { describe, expect, it, vi } from "vitest";
import { RESERVED_SHORTCUTS, Shortcuts, normalizeKey } from "./shortcuts";

describe("Shortcuts", () => {
  it("reserves WASD, P, F, ?, Escape and the tour keys, all with descriptions in the UI strings", async () => {
    const keys = RESERVED_SHORTCUTS.map((r) => r.key);
    for (const k of ["w", "a", "s", "d", "p", "f", "?", "Escape", "Space", "ArrowLeft", "ArrowRight"]) {
      expect(keys).toContain(k);
    }
    const ui = await import("../strings/ui");
    for (const r of RESERVED_SHORTCUTS) expect(ui.en).toHaveProperty([r.descriptionKey]);
  });

  it("lists reserved keys for the help overlay, then registered keys", () => {
    const s = new Shortcuts();
    s.register({ key: "m", descriptionKey: "shortcut.help", owner: "system", down: () => undefined });
    const list = s.list();
    expect(list.filter((x) => x.reserved)).toHaveLength(RESERVED_SHORTCUTS.length);
    expect(list.at(-1)).toEqual({ key: "m", descriptionKey: "shortcut.help", reserved: false });
  });

  it("refuses exhibits, reserved keys and duplicates", () => {
    const s = new Shortcuts();
    expect(() => s.register({ key: "x", descriptionKey: "k", owner: "exhibit" })).toThrow(/Exhibits/);
    expect(() => s.register({ key: "W", descriptionKey: "k", owner: "system" })).toThrow(/reserved/);
    expect(() => s.register({ key: "?", descriptionKey: "k", owner: "system" })).toThrow();
    s.register({ key: "n", descriptionKey: "k", owner: "system" });
    expect(() => s.register({ key: "N", descriptionKey: "k", owner: "system" })).toThrow();
  });

  it("binds each reserved key once, and only reserved keys", () => {
    const s = new Shortcuts();
    s.bind("p", { down: () => undefined });
    expect(() => s.bind("p", {})).toThrow(/already bound/);
    expect(() => s.bind("q", {})).toThrow(/not a reserved/);
  });

  it("dispatches down and up to the handler, normalising case and space", () => {
    const s = new Shortcuts();
    const down = vi.fn();
    const up = vi.fn();
    s.bind("w", { down, up });
    const pd = vi.fn();
    expect(s.dispatch({ key: "W", preventDefault: pd }, "down")).toBe(true);
    expect(s.dispatch({ key: "w" }, "up")).toBe(true);
    expect(down).toHaveBeenCalledTimes(1);
    expect(up).toHaveBeenCalledTimes(1);
    expect(pd).toHaveBeenCalled();
    expect(normalizeKey(" ")).toBe("Space");
    expect(s.dispatch({ key: "q" }, "down")).toBe(false);
    expect(s.dispatch({ key: "s" }, "down")).toBe(false);
  });

  it("ignores modifier combinations and typing in text fields, except Escape", () => {
    const s = new Shortcuts();
    const w = vi.fn();
    const esc = vi.fn();
    s.bind("w", { down: w });
    s.bind("Escape", { down: esc });
    expect(s.dispatch({ key: "w", ctrlKey: true }, "down")).toBe(false);
    expect(s.dispatch({ key: "w", target: { tagName: "INPUT" } }, "down")).toBe(false);
    expect(s.dispatch({ key: "Escape", target: { tagName: "INPUT" } }, "down")).toBe(true);
    expect(w).not.toHaveBeenCalled();
    expect(esc).toHaveBeenCalledTimes(1);
  });

  it("leaves Space and Enter to a focused button, so keyboard users can press it", () => {
    const s = new Shortcuts();
    const pause = vi.fn();
    s.bind("Space", { down: pause });
    expect(s.dispatch({ key: " ", target: { tagName: "BUTTON" } }, "down")).toBe(false);
    expect(pause).not.toHaveBeenCalled();
    expect(s.dispatch({ key: " ", target: { tagName: "DIV" } }, "down")).toBe(true);
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it("attaches to an event target and detaches", () => {
    const s = new Shortcuts();
    const f = vi.fn();
    s.bind("f", { down: f });
    const target = new EventTarget();
    const detach = s.attach(target);
    const key = (type: string): Event => Object.assign(new Event(type), { key: "f" });
    target.dispatchEvent(key("keydown"));
    detach();
    target.dispatchEvent(key("keydown"));
    expect(f).toHaveBeenCalledTimes(1);
  });
});
