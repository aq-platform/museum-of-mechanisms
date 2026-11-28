/** Named UI layers. With `?record=1` every layer except `captions` is hidden. */

export const RECORD_LAYER = "captions";

export interface UiLayer {
  readonly name: string;
  /** Put panels in this element. The layer itself ignores the pointer; children opt in with pointer-events: auto. */
  readonly element: HTMLElement;
  readonly visible: boolean;
  setVisible(visible: boolean): void;
}

class Layer implements UiLayer {
  private shown = true;

  constructor(
    readonly name: string,
    readonly element: HTMLElement,
    private readonly forcedHidden: boolean,
  ) {
    this.apply();
  }

  get visible(): boolean {
    return this.shown && !this.forcedHidden;
  }

  setVisible(visible: boolean): void {
    this.shown = visible;
    this.apply();
  }

  private apply(): void {
    this.element.hidden = !this.visible;
  }
}

export class UiLayers {
  private readonly layers = new Map<string, Layer>();

  constructor(
    private readonly root: HTMLElement,
    private readonly record: boolean,
  ) {}

  /** The layer called `name`, created on first use. Later layers stack above earlier ones. */
  layer(name: string): UiLayer {
    let layer = this.layers.get(name);
    if (layer === undefined) {
      const element = this.root.ownerDocument.createElement("div");
      element.dataset.layer = name;
      element.style.cssText = `position:absolute;inset:0;pointer-events:none;z-index:${this.layers.size + 1}`;
      this.root.appendChild(element);
      layer = new Layer(name, element, this.record && name !== RECORD_LAYER);
      this.layers.set(name, layer);
    }
    return layer;
  }

  names(): string[] {
    return [...this.layers.keys()];
  }
}
