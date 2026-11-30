import type { AppContext, System } from "../core/boot";
import { FpsCounter } from "../core/fps";
import { QUALITIES } from "../core/params";
import type { Quality } from "../core/params";
import { saveBlob, screenshotName } from "../core/screenshot";
import type { Runtime } from "../core/runtime";

/** What the display needs from the renderer: the PNG of the current view. */
export interface Capturer {
  capture(): Promise<Blob>;
}

export interface Display {
  /** Shows or hides the fps counter (key F). */
  toggleFps(): void;
  readonly fpsVisible: boolean;
  /** Saves a PNG screenshot (key P). Resolves to the file name. */
  screenshot(): Promise<string>;
}

/**
 * Quality selector, fps counter (F) and screenshot (P): R15, R24. They live in the `display` layer, so
 * `?record=1` hides the selector and the counter.
 */
export function installDisplay(rt: Runtime, capturer: Capturer, doc: Document = document): Display {
  const layer = rt.ui.layer("display");
  const panel = doc.createElement("div");
  panel.style.cssText =
    "position:absolute;top:0.8em;right:0.8em;display:flex;flex-direction:column;align-items:flex-end;gap:0.4em;" +
    "font:clamp(12px,0.9vw,22px) system-ui,sans-serif;color:#f1e6cf";
  layer.element.appendChild(panel);

  const fpsReadout = doc.createElement("div");
  fpsReadout.style.cssText = "background:rgba(20,17,13,0.75);padding:0.2em 0.6em;border-radius:0.3em;font-variant-numeric:tabular-nums";
  fpsReadout.dataset.fps = "";
  fpsReadout.hidden = true;

  const label = doc.createElement("label");
  label.style.cssText = "pointer-events:auto;background:rgba(20,17,13,0.75);padding:0.2em 0.6em;border-radius:0.3em";
  const select = doc.createElement("select");
  select.style.cssText = "margin-left:0.5em;font:inherit";
  for (const level of QUALITIES) {
    const option = doc.createElement("option");
    option.value = level;
    select.appendChild(option);
  }
  select.addEventListener("change", () => {
    rt.quality.set(select.value as Quality);
  });
  const caption = doc.createElement("span");
  label.append(caption, select);
  panel.append(fpsReadout, label);

  const counter = new FpsCounter();
  let fpsVisible = false;
  const showFps = (): void => {
    fpsReadout.textContent = `${Math.round(counter.fps)} ${rt.strings.ui("fps.unit")}`;
  };
  const renderLabels = (): void => {
    caption.textContent = rt.strings.ui("quality.label");
    select.setAttribute("aria-label", rt.strings.ui("quality.label"));
    for (const option of Array.from(select.options)) option.textContent = rt.strings.ui(`quality.${option.value}`);
    select.value = rt.quality.level;
    showFps();
  };
  renderLabels();
  rt.strings.changes.on(renderLabels);
  rt.quality.changes.on(renderLabels);

  rt.frames.on(({ dt }) => {
    if (counter.frame(dt) && fpsVisible) showFps();
  });

  const display: Display = {
    get fpsVisible() {
      return fpsVisible;
    },
    toggleFps() {
      fpsVisible = !fpsVisible;
      fpsReadout.hidden = !fpsVisible;
      if (fpsVisible) showFps();
    },
    async screenshot() {
      const blob = await capturer.capture();
      const name = screenshotName(new Date());
      saveBlob(doc, blob, name);
      return name;
    },
  };

  rt.shortcuts.bind("f", {
    down: (e) => {
      if (!e.repeat) display.toggleFps();
    },
  });
  rt.shortcuts.bind("p", {
    down: (e) => {
      if (!e.repeat) {
        display.screenshot().catch((error: unknown) => {
          console.error("Screenshot failed", error);
        });
      }
    },
  });
  return display;
}

export const system: System = {
  name: "display",
  init(ctx: AppContext) {
    installDisplay(ctx, ctx.view);
  },
};
