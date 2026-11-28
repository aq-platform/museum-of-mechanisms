import { CanvasTexture, SRGBColorSpace } from "three";
import { FONT_STACK } from "../../core/text-texture";
import { computeRange, niceTicks, PlotSeries, toPixelX, toPixelY } from "./plot-data";
import type { PlotArea, PlotRange, RangeOptions } from "./plot-data";

/** The part of the 2D canvas API the plot draws with, so it can be tested with a recording stand-in. */
export interface PlotContext {
  font: string;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, a0: number, a1: number): void;
  stroke(): void;
  fill(): void;
  fillText(text: string, x: number, y: number): void;
}

export interface PlotStyle {
  background: string;
  axis: string;
  grid: string;
  text: string;
}

export interface PlotLayout extends RangeOptions {
  width: number;
  height: number;
  /** Axis labels, already translated by the caller (all text lives in `src/strings`). */
  title?: string;
  xLabel?: string;
  yLabel?: string;
  style?: Partial<PlotStyle>;
  /** Draw a dot on the newest point of each series. Default true. */
  markers?: boolean;
}

export const DEFAULT_PLOT_STYLE: PlotStyle = {
  background: "rgba(16, 20, 24, 0.9)",
  axis: "#d8dde2",
  grid: "rgba(216, 221, 226, 0.18)",
  text: "#eef1f4",
};

/** Formats a tick value compactly (3 significant digits, no trailing zeros). */
export function formatTick(v: number): string {
  if (v === 0) return "0";
  const a = Math.abs(v);
  return a >= 1e4 || a < 1e-3 ? v.toExponential(1) : String(Number(v.toPrecision(3)));
}

/** The curve area inside the canvas, leaving room for ticks and labels. */
export function plotArea(layout: PlotLayout): PlotArea {
  const font = Math.max(10, layout.height / 18);
  const left = font * (layout.yLabel === undefined ? 3.4 : 4.6);
  const top = font * (layout.title === undefined ? 0.8 : 2);
  const bottom = font * (layout.xLabel === undefined ? 1.8 : 3);
  return { left, top, width: layout.width - left - font, height: layout.height - top - bottom };
}

/** Draws the whole plot: background, grid with tick labels, labels, one polyline per series and newest-point markers. */
export function drawPlot(ctx: PlotContext, series: readonly PlotSeries[], layout: PlotLayout): PlotRange {
  const style = { ...DEFAULT_PLOT_STYLE, ...layout.style };
  const range = computeRange(series, layout);
  const area = plotArea(layout);
  const font = Math.max(10, layout.height / 18);

  ctx.clearRect(0, 0, layout.width, layout.height);
  ctx.fillStyle = style.background;
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.font = `${font}px ${FONT_STACK}`;
  ctx.lineWidth = 1;
  ctx.fillStyle = style.text;

  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const v of niceTicks(range.yMin, range.yMax, 5)) {
    const py = toPixelY(range, area, v);
    ctx.strokeStyle = style.grid;
    ctx.beginPath();
    ctx.moveTo(area.left, py);
    ctx.lineTo(area.left + area.width, py);
    ctx.stroke();
    ctx.fillStyle = style.text;
    ctx.fillText(formatTick(v), area.left - font * 0.4, py);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const v of niceTicks(range.xMin, range.xMax, 6)) {
    const px = toPixelX(range, area, v);
    ctx.strokeStyle = style.grid;
    ctx.beginPath();
    ctx.moveTo(px, area.top);
    ctx.lineTo(px, area.top + area.height);
    ctx.stroke();
    ctx.fillStyle = style.text;
    ctx.fillText(formatTick(v), px, area.top + area.height + font * 0.3);
  }
  ctx.strokeStyle = style.axis;
  ctx.beginPath();
  ctx.moveTo(area.left, area.top);
  ctx.lineTo(area.left, area.top + area.height);
  ctx.lineTo(area.left + area.width, area.top + area.height);
  ctx.stroke();

  ctx.fillStyle = style.text;
  if (layout.title !== undefined) {
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(layout.title, area.left, font * 0.4);
  }
  if (layout.xLabel !== undefined) {
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(layout.xLabel, area.left + area.width / 2, layout.height - font * 0.2);
  }
  if (layout.yLabel !== undefined) {
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(layout.yLabel, font * 0.3, font * 0.4);
  }

  ctx.lineWidth = Math.max(1.5, font / 7);
  series.forEach((s, k) => {
    ctx.strokeStyle = s.color;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i < s.length; i++) {
      const x = s.x(i);
      const y = s.y(i);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < range.xMin || x > range.xMax) {
        pen = false;
        continue;
      }
      const px = toPixelX(range, area, x);
      const py = Math.min(area.top + area.height, Math.max(area.top, toPixelY(range, area, y)));
      if (pen) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
      pen = true;
    }
    ctx.stroke();
    if (layout.markers !== false && s.length > 0) {
      const x = s.x(s.length - 1);
      const y = s.y(s.length - 1);
      if (Number.isFinite(x) && Number.isFinite(y) && x >= range.xMin && x <= range.xMax) {
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(toPixelX(range, area, x), Math.min(area.top + area.height, Math.max(area.top, toPixelY(range, area, y))), font * 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (s.name !== "") {
      ctx.fillStyle = s.color;
      ctx.textAlign = "right";
      ctx.textBaseline = "top";
      ctx.fillText(s.name, area.left + area.width - font * 0.3, area.top + font * (0.2 + 1.2 * k));
    }
  });
  return range;
}

export interface LivePlotOptions extends Partial<Omit<PlotLayout, "width" | "height">> {
  /** Canvas size in pixels. Default 512 × 320. */
  width?: number;
  height?: number;
  /** Points kept per series. Default 600. */
  capacity?: number;
}

/**
 * A live 2D plot on a canvas. Add series, `push` points from `step` or `sync`, call `draw()` once per frame (it is cheap enough
 * to call from `sync`), and show `canvas` in the DOM or `texture` on a mesh. Series names, title and axis labels come
 * from the caller, translated through `rt.strings`.
 */
export class LivePlot {
  readonly canvas: HTMLCanvasElement;
  readonly texture: CanvasTexture;
  readonly series: PlotSeries[] = [];
  readonly layout: PlotLayout;
  private readonly capacity: number;
  private rangeNow: PlotRange = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };

  constructor(options: LivePlotOptions = {}) {
    const { width = 512, height = 320, capacity = 600, ...rest } = options;
    this.layout = { width, height, ...rest };
    this.capacity = capacity;
    this.canvas = document.createElement("canvas");
    this.canvas.width = width;
    this.canvas.height = height;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
  }

  /** Adds a series and returns it; push to it with `series.push(x, y)` or `plot.push(index, x, y)`. */
  addSeries(name: string, color: string, capacity = this.capacity): PlotSeries {
    const s = new PlotSeries(name, color, capacity);
    this.series.push(s);
    return s;
  }

  push(index: number, x: number, y: number): void {
    const s = this.series[index];
    if (s === undefined) throw new RangeError(`no series ${index}`);
    s.push(x, y);
  }

  /** The axis ranges used by the last `draw`. */
  get range(): PlotRange {
    return this.rangeNow;
  }

  clear(): void {
    for (const s of this.series) s.clear();
  }

  draw(): void {
    const ctx = this.canvas.getContext("2d");
    if (ctx === null) throw new Error("2D canvas is not available");
    this.rangeNow = drawPlot(ctx, this.series, this.layout);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
