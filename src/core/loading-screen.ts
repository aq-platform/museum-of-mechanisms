import type { Loading } from "./loading";
import type { Strings } from "./strings";

/** Above every UI layer, which stack from z-index 1 upwards. */
const OVERLAY_Z = 100000;

/**
 * The loading screen (R18): an opaque full-window cover with a progress bar, shown from the start of boot until the
 * first complete frame has been drawn, so no blank or half-built frame is ever visible. It is not a UI layer, so
 * `?record=1` does not hide it.
 */
export class LoadingScreen {
  readonly element: HTMLElement;
  private readonly title: HTMLElement;
  private readonly label: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly fill: HTMLElement;
  private shown = 0;
  private open = true;
  private readonly detach: Array<() => void> = [];

  constructor(
    parent: HTMLElement,
    private readonly loading: Loading,
    private readonly strings: Strings,
  ) {
    const doc = parent.ownerDocument;
    this.element = doc.createElement("div");
    this.element.dataset.loadingScreen = "";
    this.element.style.cssText =
      `position:fixed;inset:0;z-index:${OVERLAY_Z};background:#14110d;color:#f1e6cf;display:flex;flex-direction:column;` +
      "align-items:center;justify-content:center;gap:1.5em;font:clamp(14px,1.4vw,32px) system-ui,sans-serif";

    this.title = doc.createElement("h1");
    this.title.style.cssText = "margin:0;font-size:2em;font-weight:600;text-align:center";

    this.bar = doc.createElement("div");
    this.bar.setAttribute("role", "progressbar");
    this.bar.setAttribute("aria-valuemin", "0");
    this.bar.setAttribute("aria-valuemax", "100");
    this.bar.style.cssText = "width:min(30em,70vw);height:0.6em;border:1px solid #c9a24b;border-radius:0.3em;overflow:hidden";
    this.fill = doc.createElement("div");
    this.fill.style.cssText = "height:100%;width:0;background:#c9a24b";
    this.bar.appendChild(this.fill);

    this.label = doc.createElement("div");
    this.label.setAttribute("aria-live", "polite");

    this.element.append(this.title, this.bar, this.label);
    parent.appendChild(this.element);

    this.detach.push(loading.changes.on(() => this.render()), strings.changes.on(() => this.render()));
    this.render();
  }

  /** The progress shown, 0-1. It never goes backwards, even when more work is registered while loading. */
  get progress(): number {
    return this.shown;
  }

  get visible(): boolean {
    return this.open;
  }

  /** Removes the screen. Call it after the first complete frame has been drawn. */
  dismiss(): void {
    if (!this.open) return;
    this.open = false;
    for (const off of this.detach) off();
    this.element.remove();
  }

  private render(): void {
    this.shown = Math.max(this.shown, this.loading.progress);
    const percent = Math.round(this.shown * 100);
    this.title.textContent = this.strings.ui("loading.title");
    this.label.textContent = `${this.strings.ui("loading.progress")} ${percent}%`;
    this.fill.style.width = `${percent}%`;
    this.bar.setAttribute("aria-valuenow", String(percent));
    this.bar.setAttribute("aria-label", this.strings.ui("loading.progress"));
  }
}
