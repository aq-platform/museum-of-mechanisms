import { Emitter } from "./emitter";

/** The smallest window the layout is designed for (R19). */
export const MIN_VIEWPORT = { width: 1280, height: 720 } as const;
/** The largest, at which the drawing buffer is not scaled up beyond one pixel per CSS pixel. */
export const MAX_VIEWPORT = { width: 3840, height: 2160 } as const;
/** The drawing buffer never exceeds this many pixels, so a dense 4K display does not render 8K. */
export const MAX_DRAWING_PIXELS = MAX_VIEWPORT.width * MAX_VIEWPORT.height;

export interface ViewportSize {
  /** CSS pixels. */
  readonly width: number;
  readonly height: number;
  /** Drawing-buffer pixels per CSS pixel. */
  readonly pixelRatio: number;
  readonly aspect: number;
}

/**
 * The canvas size for a window of `width` × `height` CSS pixels on a display of density `devicePixelRatio`.
 * The ratio follows the display up to `maxPixelRatio` (set by the quality level) and is lowered further
 * when the buffer would exceed `MAX_DRAWING_PIXELS`. Degenerate input (a zero-size or hidden window)
 * is clamped to 1 CSS pixel so the camera never gets a NaN aspect.
 */
export function fitViewport(width: number, height: number, devicePixelRatio: number, maxPixelRatio: number): ViewportSize {
  const w = Math.max(1, Math.floor(Number.isFinite(width) ? width : 1));
  const h = Math.max(1, Math.floor(Number.isFinite(height) ? height : 1));
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const cap = Math.sqrt(MAX_DRAWING_PIXELS / (w * h));
  return { width: w, height: h, pixelRatio: Math.min(dpr, maxPixelRatio, cap), aspect: w / h };
}

/** What the viewport needs from the window. */
export interface ViewportHost {
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly devicePixelRatio: number;
  addEventListener(type: "resize", listener: () => void): void;
  removeEventListener(type: "resize", listener: () => void): void;
  matchMedia?(query: string): {
    addEventListener(type: "change", listener: () => void): void;
    removeEventListener(type: "change", listener: () => void): void;
  };
}

/** The current canvas size. Follows window resizes and changes of pixel density (R19). */
export class Viewport {
  private maxPixelRatio: number;
  private current: ViewportSize;
  /** Emitted with the new size after every change. */
  readonly changes = new Emitter<ViewportSize>();
  private stopDensity: (() => void) | null = null;
  private readonly onResize = (): void => {
    this.update();
  };

  constructor(
    private readonly host: ViewportHost,
    maxPixelRatio: number,
  ) {
    this.maxPixelRatio = maxPixelRatio;
    this.current = this.measure();
    host.addEventListener("resize", this.onResize);
    this.watchDensity();
  }

  get size(): ViewportSize {
    return this.current;
  }

  /** Applies a new pixel-ratio cap, from the quality level. */
  setMaxPixelRatio(maxPixelRatio: number): void {
    this.maxPixelRatio = maxPixelRatio;
    this.update();
  }

  /** Re-measures the window and emits when anything changed. */
  update(): void {
    const next = this.measure();
    const prev = this.current;
    if (next.width === prev.width && next.height === prev.height && next.pixelRatio === prev.pixelRatio) return;
    this.current = next;
    this.changes.emit(next);
  }

  dispose(): void {
    this.host.removeEventListener("resize", this.onResize);
    this.stopDensity?.();
    this.stopDensity = null;
  }

  private measure(): ViewportSize {
    return fitViewport(this.host.innerWidth, this.host.innerHeight, this.host.devicePixelRatio, this.maxPixelRatio);
  }

  /** The browser sends no resize event when the window moves to a display of another density; a media query does. */
  private watchDensity(): void {
    if (this.host.matchMedia === undefined) return;
    const query = this.host.matchMedia(`(resolution: ${this.host.devicePixelRatio}dppx)`);
    const onChange = (): void => {
      this.stopDensity?.();
      this.update();
      this.watchDensity();
    };
    query.addEventListener("change", onChange);
    this.stopDensity = () => {
      query.removeEventListener("change", onChange);
    };
  }
}
