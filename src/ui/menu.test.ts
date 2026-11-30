// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { EXHIBITS, STAGES } from "../catalog";
import { VISITOR_START } from "../layout";
import { Emitter } from "../core/emitter";
import { createRuntime } from "../core/runtime";
import type { Runtime } from "../core/runtime";
import type { DayNightHost } from "../core/daynight-state";
import type { TimeOfDay } from "../building/daynight";
import { Menu, menuSlot } from "./menu";
import { PASSPORT_KEY, Passport, trackInspections } from "./passport";
import type { PassportStorage } from "./passport";

const stringModules = import.meta.glob("../strings/*.ts", { eager: true });

class MemoryStorage implements PassportStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

class FakeLighting implements DayNightHost {
  time: TimeOfDay = "day";
  readonly changes = new Emitter<TimeOfDay>();
  set(time: TimeOfDay): void {
    if (time === this.time) return;
    this.time = time;
    this.changes.emit(time);
  }
}

interface Fixture {
  rt: Runtime;
  menu: Menu;
  passport: Passport;
  storage: MemoryStorage;
  lighting: FakeLighting;
}

function make(search = ""): Fixture {
  const rt = createRuntime({ search, stringModules, uiRoot: document.body.appendChild(document.createElement("div")) });
  const lighting = new FakeLighting();
  rt.daynight.attach(lighting);
  const storage = new MemoryStorage();
  const passport = new Passport(storage);
  const menu = new Menu(rt, { passport });
  return { rt, menu, passport, storage, lighting };
}

function q<T extends Element>(menu: Menu, selector: string): T {
  const found = menu.root.querySelector<T>(selector);
  if (found === null) throw new Error(`No ${selector}`);
  return found;
}

function buttonWithText(menu: Menu, text: string): HTMLButtonElement {
  const found = [...menu.root.querySelectorAll("button")].find((b) => b.textContent === text);
  if (found === undefined) throw new Error(`No button "${text}"`);
  return found;
}

describe("the menu toggles reach their runtime systems", () => {
  it("opens from the Menu button and reports it with aria-expanded", () => {
    const { menu } = make();
    const toggle = q<HTMLButtonElement>(menu, ".mm-menu-toggle");
    expect(menu.isOpen).toBe(false);
    toggle.click();
    expect(menu.isOpen).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    toggle.click();
    expect(menu.isOpen).toBe(false);
  });

  it("units: switches the museum between metric and imperial", () => {
    const { rt, menu } = make();
    menu.open();
    expect(buttonWithText(menu, "Metric")).toBeDefined();
    buttonWithText(menu, "Metric").click();
    expect(rt.units.system).toBe("imperial");
    expect(buttonWithText(menu, "Imperial")).toBeDefined();
    buttonWithText(menu, "Imperial").click();
    expect(rt.units.system).toBe("metric");
  });

  it("language: switches every string to Spanish and back", () => {
    const { rt, menu } = make();
    menu.open();
    buttonWithText(menu, "English").click();
    expect(rt.strings.lang).toBe("es");
    expect(rt.units.locale).toBe("es");
    expect(q(menu, ".mm-menu-toggle").textContent).toBe("Menú");
    expect(buttonWithText(menu, "Reiniciar todo")).toBeDefined();
    buttonWithText(menu, "Español").click();
    expect(rt.strings.lang).toBe("en");
    expect(buttonWithText(menu, "Reset all")).toBeDefined();
  });

  it("quality: switches the live runtime and light rig, and follows changes from elsewhere", () => {
    const { rt, menu } = make("?seed=7&quality=medium");
    const select = q<HTMLSelectElement>(menu, "select");
    expect(select.value).toBe("medium");
    expect([...select.options].map((o) => o.textContent)).toEqual(["Low", "Medium", "High"]);
    for (const level of ["low", "medium", "high"] as const) {
      select.value = level;
      select.dispatchEvent(new Event("change"));
      expect(rt.quality.level).toBe(level);
      expect(rt.lights.spots.some((light) => light.castShadow)).toBe(level !== "low");
    }
    rt.quality.set("low");
    expect(select.value).toBe("low");
    expect(rt.params.seed).toBe(7);
  });

  it("sound: the global mute reaches the audio engine", () => {
    const { rt, menu } = make();
    menu.open();
    const button = buttonWithText(menu, "On");
    button.click();
    expect(rt.audio.muted).toBe(true);
    expect(button.textContent).toBe("Muted");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    button.click();
    expect(rt.audio.muted).toBe(false);
  });

  it("day and night: the lighting follows, and the button follows the lighting", () => {
    const { menu, lighting } = make();
    menu.open();
    buttonWithText(menu, "Day").click();
    expect(lighting.time).toBe("night");
    expect(buttonWithText(menu, "Night")).toBeDefined();
    lighting.set("day");
    expect(buttonWithText(menu, "Day")).toBeDefined();
  });

  it("time scale: the slider covers 0.25 to 4 and sets the simulation clock, which it follows when set elsewhere", () => {
    const { rt, menu } = make();
    menu.open();
    const slider = q<HTMLInputElement>(menu, "input[type=range]");
    expect([slider.min, slider.max]).toEqual(["0.25", "4"]);
    expect(slider.value).toBe("1");
    slider.value = "3";
    slider.dispatchEvent(new Event("input"));
    expect(rt.sim.timeScale).toBe(3);
    expect(q(menu, "output").textContent).toBe("3×");
    rt.sim.setTimeScale(0.5);
    rt.frames.emit({ dt: 0.016, frame: 1 });
    expect(slider.value).toBe("0.5");
    expect(q(menu, "output").textContent).toBe("0.5×");
  });

  it("Reset all returns every mechanism and the clock to the start", () => {
    const { rt, menu } = make();
    let value = 0;
    rt.registry.register({ id: "E01", step: () => value++, reset: () => (value = 0) });
    rt.visitor.enterAt({ x: 0, z: 10, eyeY: 3, yaw: 1 });
    rt.sim.stepN(20);
    expect(value).toBe(20);
    menu.open();
    buttonWithText(menu, "Reset all").click();
    expect(value).toBe(0);
    expect(rt.sim.stepCount).toBe(0);
    expect(rt.visitor.pose).toMatchObject({ x: VISITOR_START.x, z: VISITOR_START.z, yaw: VISITOR_START.yaw });
  });

  it("offers a slot where the tour adds its Guided tour button", () => {
    const { rt, menu } = make();
    const slot = menuSlot(rt.ui, "tour");
    const button = document.createElement("button");
    button.textContent = "Guided tour";
    slot.append(button);
    expect(menu.root.contains(button)).toBe(true);
    expect(slot.closest(".mm-menu-panel")).not.toBeNull();
  });

  it("refuses a slot before the menu exists", () => {
    const rt = createRuntime({ search: "", stringModules, uiRoot: document.createElement("div") });
    expect(() => menuSlot(rt.ui, "tour")).toThrow(/after the menu/);
  });
});

describe("the passport", () => {
  it("records inspected items, persists them across a reload and clears", () => {
    const storage = new MemoryStorage();
    const first = new Passport(storage);
    first.record("E07");
    first.record("M12");
    first.record("E07");
    first.record("E99");
    expect(first.list()).toEqual(["E07", "M12"]);
    const reloaded = new Passport(storage);
    expect(reloaded.list()).toEqual(["E07", "M12"]);
    expect(reloaded.has("M12")).toBe(true);
    reloaded.clear();
    expect(reloaded.count).toBe(0);
    expect(storage.data.has(PASSPORT_KEY)).toBe(false);
    expect(new Passport(storage).count).toBe(0);
  });

  it("treats damaged or unavailable storage as empty", () => {
    const storage = new MemoryStorage();
    storage.setItem(PASSPORT_KEY, "{not json");
    expect(new Passport(storage).count).toBe(0);
    storage.setItem(PASSPORT_KEY, JSON.stringify(["E01", 5, "Z9", "M30"]));
    expect(new Passport(storage).list()).toEqual(["E01", "M30"]);
    const broken: PassportStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    const p = new Passport(broken);
    p.record("E02");
    expect(p.has("E02")).toBe(true);
    p.clear();
    expect(p.count).toBe(0);
    expect(new Passport(null).count).toBe(0);
  });

  it("stamps an item when Inspect starts on it, including a page that loads into Inspect", () => {
    const rt = createRuntime({ search: "?exhibit=E05", stringModules, uiRoot: document.createElement("div") });
    const passport = new Passport(null);
    trackInspections(rt.mode, passport);
    expect(passport.list()).toEqual(["E05"]);
    rt.mode.inspect("M03");
    rt.mode.free();
    rt.mode.tour();
    expect(passport.list()).toEqual(["E05", "M03"]);
  });

  it("shows all 70 items with their state, updates live, and clears from the dialog", () => {
    const { menu, passport, storage } = make();
    menu.open();
    buttonWithText(menu, "Passport").click();
    expect(menu.openDialogId).toBe("passport");
    expect(menu.root.querySelectorAll("li[data-item]")).toHaveLength(70);
    expect(q(menu, "[data-progress]").textContent).toBe("Inspected: 0 / 70");
    passport.record("E02");
    expect(q(menu, "[data-progress]").textContent).toBe("Inspected: 1 / 70");
    expect(q(menu, 'li[data-item="E02"]').getAttribute("data-stamped")).toBe("true");
    expect(storage.data.has(PASSPORT_KEY)).toBe(true);
    buttonWithText(menu, "Clear passport").click();
    expect(passport.count).toBe(0);
    expect(q(menu, "[data-progress]").textContent).toBe("Inspected: 0 / 70");
    expect(storage.data.has(PASSPORT_KEY)).toBe(false);
  });
});

describe("the About panel", () => {
  it("lists all 70 items with a one-line summary from the strings, in either language", () => {
    const { rt, menu } = make();
    menu.open();
    buttonWithText(menu, "About").click();
    const items = [...menu.root.querySelectorAll("li[data-item]")];
    expect(items.map((li) => li.getAttribute("data-item"))).toEqual([...EXHIBITS, ...STAGES].map((i) => i.id));
    const e01 = q(menu, 'li[data-item="E01"]').textContent ?? "";
    expect(e01).toContain(rt.strings.get("E01", "summary"));
    expect(e01).toContain("Anchor escapement and pendulum");
    for (const li of items) {
      const id = li.getAttribute("data-item") ?? "";
      const expected = rt.strings.has(id, "summary") ? rt.strings.get(id, "summary") : rt.strings.ui(`about.summary.${id}`);
      expect(li.textContent, id).toContain(expected);
    }
    rt.strings.setLang("es");
    for (const li of menu.root.querySelectorAll("li[data-item]")) {
      const id = li.getAttribute("data-item") ?? "";
      expect(li.textContent).toContain(rt.strings.has(id, "summary") ? rt.strings.get(id, "summary") : rt.strings.ui(`about.summary.${id}`));
    }
    expect(q(menu, "h2#mm-dialog-title").textContent).toBe("Acerca del museo");
  });
});

describe("the help overlay and keyboard use", () => {
  it("opens on ? and lists every shortcut in the registry, including later registrations", () => {
    const { rt, menu } = make();
    rt.shortcuts.register({ key: "m", descriptionKey: "daynight.toggle", owner: "system" });
    expect(rt.shortcuts.dispatch({ key: "?" }, "down")).toBe(true);
    expect(menu.openDialogId).toBe("help");
    const rows = [...menu.root.querySelectorAll("tbody tr")];
    const all = rt.shortcuts.list();
    expect(rows).toHaveLength(all.length);
    all.forEach((s, i) => {
      expect(rows[i]?.textContent).toContain(rt.strings.ui(s.descriptionKey));
    });
    expect(rows.map((r) => r.querySelector("kbd")?.textContent)).toEqual(expect.arrayContaining(["W", "P", "F", "?", "Esc", "Space", "←", "→", "1", "2", "4", "M"]));
    expect(rt.shortcuts.dispatch({ key: "?" }, "down")).toBe(true);
    expect(menu.openDialogId).toBeNull();
  });

  it("closes the dialog with Escape and returns focus to the control that opened it", () => {
    const { menu } = make();
    menu.open();
    const opener = buttonWithText(menu, "Help and shortcuts");
    opener.focus();
    opener.click();
    expect(document.activeElement).toBe(buttonWithText(menu, "Close"));
    buttonWithText(menu, "Close").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(menu.openDialogId).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(menu.isOpen).toBe(true);
    opener.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(menu.isOpen).toBe(false);
    expect(document.activeElement).toBe(q(menu, ".mm-menu-toggle"));
  });

  it("keeps Tab inside an open dialog", () => {
    const { menu } = make();
    menu.openDialog("passport");
    const close = buttonWithText(menu, "Close");
    const clear = buttonWithText(menu, "Clear passport");
    clear.focus();
    clear.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(close);
    close.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(clear);
  });

  it("lets keyboard users focus and scroll every dialog and reach the tour slot control", () => {
    const { rt, menu } = make();
    const tour = document.createElement("button");
    tour.textContent = "Guided tour";
    menuSlot(rt.ui, "tour").append(tour);
    menu.open();
    tour.focus();
    expect(document.activeElement).toBe(tour);
    for (const name of ["about", "help", "passport"] as const) {
      menu.openDialog(name);
      const controls = [...menu.root.querySelectorAll<HTMLElement>(".mm-dialog button, .mm-dialog [tabindex]")].filter((node) => !node.closest("[hidden]"));
      expect(controls.length).toBe(name === "passport" ? 3 : 2);
      for (const control of controls) {
        expect(control.tabIndex).toBeGreaterThanOrEqual(0);
        control.focus();
        expect(document.activeElement).toBe(control);
      }
      const body = q<HTMLElement>(menu, ".mm-dialog-body");
      expect(body.tabIndex).toBe(0);
      menu.closeDialogWindow();
    }
    expect(document.activeElement).toBe(tour);
  });

  it("makes every control a native, focusable element with a focus indicator", () => {
    const { menu } = make();
    menu.open();
    // The dialog is closed, so its own buttons are hidden and out of the tab order.
    const controls = [...menu.root.querySelectorAll<HTMLElement>("button, select, input, a[href], textarea, [tabindex]")].filter((c) => c.closest("[hidden]") === null);
    // Menu button, units, language, quality, sound, lighting, time scale, help, passport, about, Reset all.
    expect(controls.length).toBeGreaterThanOrEqual(11);
    for (const c of controls) {
      expect(["BUTTON", "SELECT", "INPUT"]).toContain(c.tagName);
      expect(c.tabIndex, c.outerHTML).toBeGreaterThanOrEqual(0);
      expect(c.closest("[hidden]"), c.outerHTML).toBeNull();
      c.focus();
      expect(document.activeElement, c.outerHTML).toBe(c);
    }
    expect(document.head.querySelector("#mm-menu-style")?.textContent).toContain(":focus-visible");
    // Everything the menu needs is on that list: the three dialogs open from buttons, so none depends on a shortcut.
    for (const name of ["Help and shortcuts", "Passport", "About"]) expect(controls.some((c) => c.textContent === name)).toBe(true);
  });
});
