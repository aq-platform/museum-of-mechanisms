import { CanvasTexture, SRGBColorSpace } from "three";

/** System fonts only: no font is ever downloaded. */
export const FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
export const MONO_STACK = 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

export type Measure = (text: string) => number;

/** Greedy word wrap. A word wider than `maxWidth` gets a line of its own. Blank lines in the text are kept. */
export function wrapLines(text: string, maxWidth: number, measure: Measure): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter((w) => w.length > 0)) {
      const candidate = line === "" ? word : `${line} ${word}`;
      if (line !== "" && measure(candidate) > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    lines.push(line);
  }
  return lines;
}

export interface TextTextureOptions {
  /** Canvas width in pixels. Default 512. */
  width?: number;
  /** Canvas height in pixels. Default: fitted to the wrapped text. */
  height?: number;
  fontSize?: number;
  lineHeight?: number;
  color?: string;
  /** CSS colour, or undefined for a transparent background. */
  background?: string;
  padding?: number;
  align?: "left" | "center" | "right";
  bold?: boolean;
  /** Font family list. Default FONT_STACK. */
  family?: string;
}

export interface TextTexture {
  readonly texture: CanvasTexture;
  readonly canvas: HTMLCanvasElement;
  /** width / height of the canvas, for sizing the plane that shows it. */
  readonly aspect: number;
  /** Redraws with new text (a language change, a live counter). */
  setText(text: string): void;
  dispose(): void;
}

/** Renders text to a canvas texture for placards, signs, number plates and captions. */
export function createTextTexture(text: string, options: TextTextureOptions = {}): TextTexture {
  const width = options.width ?? 512;
  const fontSize = options.fontSize ?? 32;
  const lineHeight = options.lineHeight ?? fontSize * 1.25;
  const padding = options.padding ?? fontSize * 0.5;
  const font = `${options.bold === true ? "bold " : ""}${fontSize}px ${options.family ?? FONT_STACK}`;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;

  const draw = (value: string): void => {
    const ctx = canvas.getContext("2d");
    if (ctx === null) throw new Error("2D canvas is not available");
    ctx.font = font;
    const lines = wrapLines(value, width - 2 * padding, (s) => ctx.measureText(s).width);
    const height = options.height ?? Math.ceil(lines.length * lineHeight + 2 * padding);
    if (canvas.height !== height) canvas.height = height;
    ctx.font = font;
    ctx.clearRect(0, 0, width, height);
    if (options.background !== undefined) {
      ctx.fillStyle = options.background;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.fillStyle = options.color ?? "#ffffff";
    ctx.textBaseline = "top";
    const align = options.align ?? "left";
    ctx.textAlign = align;
    const x = align === "left" ? padding : align === "center" ? width / 2 : width - padding;
    lines.forEach((line, i) => {
      ctx.fillText(line, x, padding + i * lineHeight);
    });
    texture.needsUpdate = true;
  };

  draw(text);
  return {
    texture,
    canvas,
    get aspect() {
      return canvas.width / canvas.height;
    },
    setText: draw,
    dispose: () => {
      texture.dispose();
    },
  };
}
