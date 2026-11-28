import type { Quality } from "../core/params";
import { QUALITIES } from "../core/params";
import type { Runtime } from "../core/runtime";
import { LANGS } from "../core/strings";
import type { Lang } from "../core/strings";
import { MAX_TIME_SCALE, MIN_TIME_SCALE } from "../core/sim";
import { formatNumber } from "../core/units";
import { aboutContent, helpContent, passportContent } from "./dialogs";
import { ensureStyle, el, setAttr, setText } from "./dom";
import type { Passport } from "./passport";

export type MenuRuntime = Pick<Runtime, "ui" | "strings" | "units" | "audio" | "daynight" | "sim" | "shortcuts" | "frames" | "params" | "resetAll">;

export interface MenuOptions {
  readonly passport: Passport;
  /** The address of the page, used to build the address a quality change reloads. */
  readonly href: string;
  /** Loads another address. A quality change needs a new page, because the renderer is created at the chosen quality. */
  navigate(url: string): void;
}

export type DialogName = "help" | "passport" | "about";

export const TIME_SCALE_STEP = 0.25;

const LAYER = "menu";
const SLOT_ATTRIBUTE = "data-slot";

/** The address that loads the museum at `quality`, keeping every other parameter. */
export function qualityUrl(href: string, quality: Quality): string {
  const url = new URL(href);
  url.searchParams.set("quality", quality);
  return url.toString();
}

/**
 * The container inside the menu where another system adds its own control, such as the tour's "Guided tour" button.
 * Throws when the menu has not been built yet, so the adding system must start after it.
 */
export function menuSlot(ui: Runtime["ui"], name: "tour"): HTMLElement {
  const slot = ui.layer(LAYER).element.querySelector<HTMLElement>(`[${SLOT_ATTRIBUTE}="${name}"]`);
  if (slot === null) throw new Error(`The menu has no "${name}" slot yet: start this system after the menu`);
  return slot;
}

/**
 * The museum menu (R11, R12, R13, R14, R15, R21, R22, R28): toggles for units, language, quality, sound, day and night and the
 * time scale, Reset all, and the help, passport and About dialogs. Every control is a native element, so it takes keyboard focus
 * and shows a focus ring. Escape closes the dialog, then the menu.
 */
export class Menu {
  readonly root: HTMLElement;
  private readonly doc: Document;
  private readonly toggle: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly title: HTMLElement;
  private readonly units: HTMLButtonElement;
  private readonly language: HTMLButtonElement;
  private readonly quality: HTMLSelectElement;
  private readonly sound: HTMLButtonElement;
  private readonly lighting: HTMLButtonElement;
  private readonly scale: HTMLInputElement;
  private readonly scaleOutput: HTMLOutputElement;
  private readonly rows = new Map<string, HTMLElement>();
  private readonly resetAll: HTMLButtonElement;
  private readonly openers = new Map<DialogName, HTMLButtonElement>();
  private readonly backdrop: HTMLElement;
  private readonly dialog: HTMLElement;
  private readonly dialogTitle: HTMLElement;
  private readonly dialogBody: HTMLElement;
  private readonly dialogActions: HTMLElement;
  private readonly clearPassport: HTMLButtonElement;
  private readonly closeDialog: HTMLButtonElement;
  private openDialogName: DialogName | null = null;
  private returnFocus: HTMLElement | null = null;

  constructor(
    private readonly rt: MenuRuntime,
    private readonly options: MenuOptions,
  ) {
    const layer = rt.ui.layer(LAYER);
    this.doc = layer.element.ownerDocument;
    const doc = this.doc;
    ensureStyle(doc);

    this.toggle = el(doc, "button", { type: "button", class: "mm-menu-toggle", "aria-expanded": "false", "aria-controls": "mm-menu-panel" });
    this.title = el(doc, "h2", { id: "mm-menu-title" });
    this.units = el(doc, "button", { type: "button" });
    this.language = el(doc, "button", { type: "button" });
    this.quality = el(doc, "select", { id: "mm-menu-quality" });
    for (const q of QUALITIES) this.quality.append(el(doc, "option", { value: q }));
    this.sound = el(doc, "button", { type: "button" });
    this.lighting = el(doc, "button", { type: "button" });
    this.scale = el(doc, "input", {
      type: "range",
      id: "mm-menu-scale",
      min: String(MIN_TIME_SCALE),
      max: String(MAX_TIME_SCALE),
      step: String(TIME_SCALE_STEP),
    });
    this.scaleOutput = el(doc, "output", { for: "mm-menu-scale" });
    this.resetAll = el(doc, "button", { type: "button" });
    const slot = el(doc, "div", { class: "mm-slot", [SLOT_ATTRIBUTE]: "tour" });

    const row = (key: string, control: Node, label?: HTMLElement): HTMLElement => {
      const text = label ?? el(doc, "span");
      this.rows.set(key, text);
      return el(doc, "div", { class: "mm-row" }, text, control);
    };
    const scaleLabel = el(doc, "label", { for: "mm-menu-scale" });
    const qualityLabel = el(doc, "label", { for: "mm-menu-quality" });
    const actions = el(doc, "div", { class: "mm-actions" });
    for (const name of ["help", "passport", "about"] as const) {
      const button = el(doc, "button", { type: "button", "aria-haspopup": "dialog" });
      this.openers.set(name, button);
      actions.append(button);
    }
    actions.append(this.resetAll);

    this.panel = el(
      doc,
      "section",
      { id: "mm-menu-panel", class: "mm-menu-panel", role: "region", "aria-labelledby": "mm-menu-title" },
      this.title,
      row("units", this.units),
      row("language", this.language),
      row("quality", this.quality, qualityLabel),
      row("sound", this.sound),
      row("lighting", this.lighting),
      el(doc, "div", { class: "mm-row" }, scaleLabel, this.scale, this.scaleOutput),
      slot,
      actions,
    );
    this.rows.set("timeScale", scaleLabel);
    this.panel.hidden = true;

    this.dialogTitle = el(doc, "h2", { id: "mm-dialog-title" });
    this.closeDialog = el(doc, "button", { type: "button" });
    this.dialogBody = el(doc, "div", { class: "mm-dialog-body" });
    this.clearPassport = el(doc, "button", { type: "button" });
    this.dialogActions = el(doc, "div", { class: "mm-dialog-actions" }, this.clearPassport);
    this.dialog = el(
      doc,
      "div",
      { class: "mm-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "mm-dialog-title" },
      el(doc, "div", { class: "mm-dialog-head" }, this.dialogTitle, this.closeDialog),
      this.dialogBody,
      this.dialogActions,
    );
    this.backdrop = el(doc, "div", { class: "mm-backdrop" }, this.dialog);
    this.backdrop.hidden = true;

    this.root = el(doc, "div", { class: "mm-menu" }, this.toggle, this.panel, this.backdrop);
    layer.element.append(this.root);

    this.wire();
    this.render();
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  get openDialogId(): DialogName | null {
    return this.openDialogName;
  }

  open(): void {
    if (this.isOpen) return;
    this.panel.hidden = false;
    this.render();
  }

  close(): void {
    if (!this.isOpen) return;
    this.panel.hidden = true;
    this.render();
  }

  openDialog(name: DialogName): void {
    if (this.openDialogName === null) {
      const active = this.doc.activeElement;
      this.returnFocus = active instanceof HTMLElement ? active : null;
    }
    this.openDialogName = name;
    this.backdrop.hidden = false;
    this.render();
    this.renderDialog();
    this.closeDialog.focus();
  }

  /** Closes the dialog and returns focus to where it was. */
  closeDialogWindow(): void {
    if (this.openDialogName === null) return;
    this.openDialogName = null;
    this.backdrop.hidden = true;
    const back = this.returnFocus !== null && this.returnFocus.isConnected && !this.returnFocus.closest("[hidden]") ? this.returnFocus : this.toggle;
    this.returnFocus = null;
    back.focus();
  }

  private wire(): void {
    const { rt, options } = this;
    this.toggle.addEventListener("click", () => {
      if (this.isOpen) this.close();
      else this.open();
    });
    this.units.addEventListener("click", () => {
      rt.units.toggle();
    });
    this.language.addEventListener("click", () => {
      const next: Lang = LANGS[(LANGS.indexOf(rt.strings.lang) + 1) % LANGS.length] ?? "en";
      rt.strings.setLang(next);
    });
    this.quality.addEventListener("change", () => {
      const chosen = QUALITIES.find((q) => q === this.quality.value);
      if (chosen !== undefined && chosen !== rt.params.quality) options.navigate(qualityUrl(options.href, chosen));
    });
    this.sound.addEventListener("click", () => {
      rt.audio.setMuted(!rt.audio.muted);
      this.render();
    });
    this.lighting.addEventListener("click", () => {
      rt.daynight.toggle();
    });
    this.scale.addEventListener("input", () => {
      rt.sim.setTimeScale(Number(this.scale.value));
      this.render();
    });
    this.resetAll.addEventListener("click", () => {
      rt.resetAll();
    });
    for (const [name, button] of this.openers) {
      button.addEventListener("click", () => {
        this.openDialog(name);
      });
    }
    this.closeDialog.addEventListener("click", () => {
      this.closeDialogWindow();
    });
    this.clearPassport.addEventListener("click", () => {
      options.passport.clear();
    });

    this.root.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (this.openDialogName !== null) this.closeDialogWindow();
        else if (this.isOpen) {
          this.close();
          this.toggle.focus();
        } else return;
        event.preventDefault();
        event.stopPropagation();
      } else if (event.key === "Tab" && this.openDialogName !== null) {
        this.trapFocus(event);
      }
    });

    rt.shortcuts.bind("?", {
      down: () => {
        if (this.openDialogName === "help") this.closeDialogWindow();
        else this.openDialog("help");
      },
    });

    const refresh = (): void => {
      this.render();
      this.renderDialog();
    };
    rt.strings.changes.on(refresh);
    rt.units.changes.on(refresh);
    rt.daynight.changes.on(refresh);
    options.passport.changes.on(refresh);
    // The time scale and the mute can also change from outside (window.__museum), so an open menu follows them.
    rt.frames.on(() => {
      if (this.isOpen) this.render();
    });
  }

  /** Keeps Tab inside the open dialog. */
  private trapFocus(event: KeyboardEvent): void {
    const focusable = [...this.dialog.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]")].filter((n) => !n.closest("[hidden]"));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (first === undefined || last === undefined) return;
    const active = this.doc.activeElement;
    if (event.shiftKey && (active === first || !this.dialog.contains(active))) {
      last.focus();
      event.preventDefault();
    } else if (!event.shiftKey && (active === last || !this.dialog.contains(active))) {
      first.focus();
      event.preventDefault();
    }
  }

  /** Brings every label and value up to date with the runtime. Cheap enough to run every frame while the menu is open. */
  private render(): void {
    const { rt } = this;
    const ui = (key: string): string => rt.strings.ui(key);
    const state = (label: string, value: string): string => `${label}: ${value}`;

    setText(this.toggle, ui("menu.open"));
    setAttr(this.toggle, "aria-expanded", String(this.isOpen));
    setText(this.title, ui("menu.title"));
    setText(this.units, ui(`units.${rt.units.system}`));
    setAttr(this.units, "aria-label", state(ui("menu.units"), ui(`units.${rt.units.system}`)));
    setText(this.language, ui(`lang.${rt.strings.lang}`));
    setAttr(this.language, "aria-label", state(ui("menu.language"), ui(`lang.${rt.strings.lang}`)));
    const soundText = ui(rt.audio.muted ? "sound.off" : "sound.on");
    setText(this.sound, soundText);
    setAttr(this.sound, "aria-pressed", String(rt.audio.muted));
    setAttr(this.sound, "aria-label", state(ui("menu.sound"), soundText));
    const lightText = ui(`daynight.${rt.daynight.time}`);
    setText(this.lighting, lightText);
    setAttr(this.lighting, "aria-label", state(ui("menu.lighting"), lightText));
    setText(this.resetAll, ui("menu.resetAll"));
    for (const [key, node] of this.rows) setText(node, ui(`menu.${key}`));

    for (const option of this.quality.options) setText(option, ui(`quality.${option.value}`));
    if (this.quality.value !== rt.params.quality) this.quality.value = rt.params.quality;
    const scale = String(rt.sim.timeScale);
    if (this.scale.value !== scale) this.scale.value = scale;
    setText(this.scaleOutput, `${formatNumber(rt.sim.timeScale, rt.strings.lang)}×`);
    setAttr(this.scale, "aria-valuetext", `${formatNumber(rt.sim.timeScale, rt.strings.lang)}×`);

    for (const [name, button] of this.openers) setText(button, ui(`menu.${name}`));
    setText(this.closeDialog, ui("menu.close"));
  }

  /** Redraws the open dialog. Called when something it shows changes, not every frame, so scrolling and selection survive. */
  private renderDialog(): void {
    const name = this.openDialogName;
    if (name === null) return;
    const { rt, doc } = this;
    const ui = (key: string): string => rt.strings.ui(key);
    setText(this.dialogTitle, ui(name === "help" ? "help.title" : name === "passport" ? "passport.title" : "about.title"));
    this.dialogActions.hidden = name !== "passport";
    setText(this.clearPassport, ui("passport.clear"));
    const content =
      name === "help" ? helpContent(doc, rt.strings, rt.shortcuts) : name === "about" ? aboutContent(doc, rt.strings) : passportContent(doc, rt.strings, this.options.passport);
    const scroll = this.dialogBody.scrollTop;
    this.dialogBody.replaceChildren(content);
    this.dialogBody.scrollTop = scroll;
  }
}
