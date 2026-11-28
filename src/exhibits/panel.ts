import type { Runtime } from "../core/runtime";
import { formatNumber } from "../core/units";
import type { ExhibitHost } from "./host";
import { SPEED_MAX, SPEED_MIN, SPEED_STEP } from "./types";
import { HOW_IT_WORKS_STEPS } from "./types";
import type { Control, ControlUnit, GridControl, PadControl, Point2 } from "./types";

const STYLE_ID = "mm-exhibit-panel-style";

const STYLE = `
.mm-panel { position: absolute; width: 320px; box-sizing: border-box; max-height: calc(100vh - 16px); overflow: auto;
  padding: 12px 14px; border-radius: 8px; background: rgba(24, 18, 10, 0.92); color: #f6eed8;
  font: 14px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; pointer-events: auto; }
.mm-panel h2 { margin: 0 0 2px; font-size: 16px; }
.mm-panel .mm-status { margin: 0 0 8px; color: #e0c36a; font-size: 13px; }
.mm-panel .mm-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 6px 0; }
.mm-panel label { display: flex; align-items: center; gap: 6px; }
.mm-panel .mm-field { display: flex; flex-direction: column; align-items: stretch; gap: 2px; margin: 8px 0; }
.mm-panel button, .mm-panel select, .mm-panel input[type="number"], .mm-panel input[type="text"] {
  font: inherit; color: #1d1a14; background: #f4ecd4; border: 1px solid #b59a4a; border-radius: 4px; padding: 3px 8px; }
.mm-panel button[aria-pressed="true"] { background: #e0b84a; }
.mm-panel input[type="range"] { flex: 1; min-width: 0; }
.mm-panel .mm-caption { margin: 6px 0; color: #e0c36a; }
.mm-panel button:disabled { opacity: 0.6; }
.mm-panel dl { display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; margin: 10px 0 0; }
.mm-panel dt { color: #cdbf9a; }
.mm-panel dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
.mm-panel .mm-grid { display: grid; gap: 2px; }
.mm-panel .mm-grid button { min-width: 0; padding: 4px 0; }
.mm-panel canvas { background: #f4ecd4; border-radius: 4px; touch-action: none; }
.mm-panel :focus-visible { outline: 3px solid #ffbf47; outline-offset: 2px; }
`;

function ensureStyle(doc: Document): void {
  if (doc.getElementById(STYLE_ID) !== null) return;
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLE;
  doc.head.appendChild(style);
}

type Child = Node | string;

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  props: Partial<Record<string, string>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

const PAD_SIZE = 240;

/**
 * The DOM panel of one exhibit (R02-R04, R06, R11): playback controls, cutaway, the exhibit's own controls and its
 * live readouts. Every control is a native element, so it is reachable by keyboard and shows a focus ring.
 */
export class ExhibitPanel {
  readonly element: HTMLElement;
  private readonly doc: Document;
  private readonly updaters: (() => void)[] = [];

  constructor(
    private readonly rt: Runtime,
    private readonly host: ExhibitHost,
    parent: HTMLElement,
  ) {
    this.doc = parent.ownerDocument;
    ensureStyle(this.doc);
    this.element = el(this.doc, "section", { class: "mm-panel", "data-exhibit": host.id });
    parent.appendChild(this.element);
    this.build();
    rt.strings.changes.on(() => {
      this.build();
    });
    host.changes.on(() => {
      this.refresh();
    });
  }

  /** Brings every value on the panel up to date: status, playback, control values and readouts. */
  refresh(): void {
    for (const update of this.updaters) update();
  }

  private text(key: string): string {
    return this.rt.strings.get(this.host.id, key);
  }

  private format(value: number, unit: ControlUnit): string {
    if (unit === "none" || unit === "count") return formatNumber(value, this.rt.units.locale);
    if (unit === "ratio") return `${formatNumber(value, this.rt.units.locale)}×`;
    return this.rt.units.format(value, unit);
  }

  private build(): void {
    const { rt, host, doc } = this;
    const ui = (key: string): string => rt.strings.ui(key);
    this.updaters.length = 0;
    this.element.replaceChildren();
    this.element.setAttribute("aria-label", `${host.id} ${rt.strings.itemName(host.id)}`);

    const status = el(doc, "p", { class: "mm-status", "aria-live": "polite" });
    this.element.append(el(doc, "h2", {}, `${host.id}  ${rt.strings.itemName(host.id)}`), status);

    const play = el(doc, "button", { type: "button", "data-action": "play" });
    play.addEventListener("click", () => {
      host.setPlaying(!host.playing);
    });
    const reset = el(doc, "button", { type: "button", "data-action": "reset" }, ui("panel.reset"));
    reset.addEventListener("click", () => {
      host.resetModel();
    });
    const speed = el(doc, "input", {
      type: "range",
      "data-action": "speed",
      min: String(SPEED_MIN),
      max: String(SPEED_MAX),
      step: String(SPEED_STEP),
    });
    speed.addEventListener("input", () => {
      host.setSpeed(Number(speed.value));
    });
    const speedOut = el(doc, "output");
    const cutaway = el(doc, "input", { type: "checkbox", "data-action": "cutaway" });
    cutaway.addEventListener("change", () => {
      host.setCutaway(cutaway.checked);
    });
    this.element.append(
      el(doc, "div", { class: "mm-row" }, play, reset),
      el(doc, "label", { class: "mm-row" }, ui("panel.speed"), speed, speedOut),
      el(doc, "label", { class: "mm-row" }, cutaway, ui("panel.cutaway")),
    );
    this.updaters.push(() => {
      status.textContent = ui(`status.${host.status}`);
      play.textContent = host.playing ? ui("panel.pause") : ui("panel.play");
      play.setAttribute("aria-pressed", String(!host.playing));
      if (this.doc.activeElement !== speed) speed.value = String(host.speed);
      speedOut.textContent = `${formatNumber(host.speed, rt.units.locale, 2)}×`;
      cutaway.checked = host.cutaway;
    });

    if (host.isShowpiece) this.buildShowpiece();

    const controls = el(doc, "div", { class: "mm-controls" });
    for (const control of host.core.controls) controls.append(this.buildControl(control));
    this.element.append(controls);

    const list = el(doc, "dl");
    for (const readout of host.definition.readouts) {
      const value = el(doc, "dd", { "data-readout": readout.key });
      list.append(el(doc, "dt", {}, this.text(`readout.${readout.key}`)), value);
      this.updaters.push(() => {
        const v = host.core.model.metrics[readout.key];
        value.textContent = typeof v === "number" ? this.format(v, readout.unit) : "—";
      });
    }
    this.element.append(list);
    this.refresh();
  }

  /** Showpieces: the exploded view, and the how-it-works sequence with the caption of its current step. */
  private buildShowpiece(): void {
    const { rt, host, doc } = this;
    const ui = (key: string): string => rt.strings.ui(key);
    const exploded = el(doc, "button", { type: "button", "data-action": "exploded" }, ui("panel.exploded"));
    exploded.addEventListener("click", () => {
      host.playExploded();
    });
    const how = el(doc, "button", { type: "button", "data-action": "how-it-works" });
    how.addEventListener("click", () => {
      if (host.step === 0) host.playHowItWorks();
      else host.stopHowItWorks();
    });
    const caption = el(doc, "p", { class: "mm-caption", "data-step-caption": "", "aria-live": "polite" });
    this.element.append(el(doc, "div", { class: "mm-row" }, exploded, how), caption);
    this.updaters.push(() => {
      exploded.disabled = host.exploding;
      how.textContent = host.step === 0 ? ui("panel.howItWorks") : ui("panel.stopHowItWorks");
      how.setAttribute("aria-pressed", String(host.step !== 0));
      caption.textContent =
        host.step === 0 ? "" : `${ui("panel.step")} ${host.step}/${HOW_IT_WORKS_STEPS}: ${this.text(`step.${host.step}`)}`;
    });
  }

  private buildControl(control: Control): HTMLElement {
    const { doc } = this;
    const label = this.text(`control.${control.id}`);
    const mark = { "data-control": control.id };
    switch (control.kind) {
      case "button": {
        const b = el(doc, "button", { type: "button", ...mark }, label);
        b.addEventListener("click", () => {
          control.run();
          this.refresh();
        });
        return el(doc, "div", { class: "mm-row" }, b);
      }
      case "toggle": {
        const box = el(doc, "input", { type: "checkbox", ...mark });
        box.addEventListener("change", () => {
          control.set(box.checked);
          this.refresh();
        });
        this.updaters.push(() => {
          box.checked = control.get();
        });
        return el(doc, "label", { class: "mm-row" }, box, label);
      }
      case "slider": {
        const input = el(doc, "input", {
          type: "range",
          min: String(control.min),
          max: String(control.max),
          step: String(control.step),
          ...mark,
        });
        const out = el(doc, "output");
        input.addEventListener("input", () => {
          control.set(Number(input.value));
          this.refresh();
        });
        this.updaters.push(() => {
          const v = control.get();
          if (this.doc.activeElement !== input) input.value = String(v);
          out.textContent = this.format(v, control.unit);
          input.setAttribute("aria-valuetext", out.textContent);
        });
        return el(doc, "label", { class: "mm-field" }, label, el(doc, "span", { class: "mm-row" }, input, out));
      }
      case "number": {
        const input = el(doc, "input", {
          type: "number",
          min: String(control.min),
          max: String(control.max),
          step: String(control.step),
          ...mark,
        });
        input.addEventListener("change", () => {
          const v = Number(input.value);
          if (input.value !== "" && Number.isFinite(v)) control.set(Math.min(control.max, Math.max(control.min, v)));
          this.refresh();
        });
        this.updaters.push(() => {
          if (this.doc.activeElement !== input) input.value = String(control.get());
        });
        return el(doc, "label", { class: "mm-field" }, label, input);
      }
      case "select": {
        const select = el(doc, "select", mark);
        for (const option of control.options) {
          select.append(el(doc, "option", { value: option }, this.text(`option.${control.id}.${option}`)));
        }
        select.addEventListener("change", () => {
          control.set(select.value);
          this.refresh();
        });
        this.updaters.push(() => {
          select.value = control.get();
        });
        return el(doc, "label", { class: "mm-field" }, label, select);
      }
      case "text": {
        const input = el(doc, "input", { type: "text", maxlength: String(control.maxLength), ...mark });
        input.addEventListener("input", () => {
          control.set(input.value.slice(0, control.maxLength));
        });
        this.updaters.push(() => {
          if (this.doc.activeElement !== input) input.value = control.get();
        });
        return el(doc, "label", { class: "mm-field" }, label, input);
      }
      case "grid":
        return this.buildGrid(control, label);
      case "pad":
        return this.buildPad(control, label);
    }
  }

  private buildGrid(control: GridControl, label: string): HTMLElement {
    const { doc } = this;
    const grid = el(doc, "div", { class: "mm-grid", role: "group", "aria-label": label, "data-control": control.id });
    grid.style.gridTemplateColumns = `repeat(${control.cols}, 1fr)`;
    const cells: HTMLButtonElement[] = [];
    for (let r = 0; r < control.rows; r++) {
      for (let c = 0; c < control.cols; c++) {
        const cell = el(doc, "button", { type: "button", "aria-label": `${label} ${r + 1},${c + 1}` });
        cell.addEventListener("click", () => {
          control.set(r, c, !control.get(r, c));
          this.refresh();
        });
        cell.addEventListener("keydown", (e) => {
          const dr = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          const dc = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (dr === 0 && dc === 0) return;
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= control.rows || nc < 0 || nc >= control.cols) return;
          e.preventDefault();
          cells[nr * control.cols + nc]?.focus();
        });
        cells.push(cell);
        grid.append(cell);
      }
    }
    this.updaters.push(() => {
      cells.forEach((cell, i) => {
        const on = control.get(Math.floor(i / control.cols), i % control.cols);
        cell.setAttribute("aria-pressed", String(on));
        cell.textContent = on ? "■" : "□";
      });
    });
    return el(doc, "div", { class: "mm-field" }, label, grid);
  }

  private buildPad(control: PadControl, label: string): HTMLElement {
    const { doc } = this;
    const canvas = el(doc, "canvas", { width: String(PAD_SIZE), height: String(PAD_SIZE), tabindex: "0", role: "img", "aria-label": label, "data-control": control.id });
    const g = canvas.getContext("2d");
    const trace = (path: readonly Point2[]): void => {
      if (g === null) return;
      g.clearRect(0, 0, PAD_SIZE, PAD_SIZE);
      g.strokeStyle = "#1d1a14";
      g.lineWidth = 3;
      g.beginPath();
      path.forEach((p, i) => {
        if (i === 0) g.moveTo(p.x * PAD_SIZE, p.y * PAD_SIZE);
        else g.lineTo(p.x * PAD_SIZE, p.y * PAD_SIZE);
      });
      g.stroke();
    };
    const unit = (e: PointerEvent): Point2 => {
      const box = canvas.getBoundingClientRect();
      const w = box.width > 0 ? box.width : PAD_SIZE;
      const h = box.height > 0 ? box.height : PAD_SIZE;
      return { x: Math.min(1, Math.max(0, (e.clientX - box.left) / w)), y: Math.min(1, Math.max(0, (e.clientY - box.top) / h)) };
    };
    let path: Point2[] | null = null;
    canvas.addEventListener("pointerdown", (e) => {
      path = [unit(e)];
      canvas.setPointerCapture?.(e.pointerId);
      trace(path);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (path === null) return;
      path.push(unit(e));
      trace(path);
    });
    const finish = (): void => {
      if (path !== null && path.length > 1) control.draw(path);
      path = null;
    };
    canvas.addEventListener("pointerup", finish);
    canvas.addEventListener("pointercancel", finish);

    const presets = el(doc, "div", { class: "mm-row" });
    for (const preset of control.presets) {
      const b = el(doc, "button", { type: "button", "data-preset": preset.id }, this.text(`preset.${control.id}.${preset.id}`));
      b.addEventListener("click", () => {
        trace(preset.path);
        control.draw(preset.path);
        this.refresh();
      });
      presets.append(b);
    }
    return el(doc, "div", { class: "mm-field" }, label, canvas, presets);
  }
}
