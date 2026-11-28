/** The data path of the live plot: ring-buffered series, axis ranges, tick marks and the map to pixels. No DOM. */

export class PlotSeries {
  private xs: Float64Array;
  private ys: Float64Array;
  private start = 0;
  private count = 0;

  constructor(
    readonly name: string,
    readonly color: string,
    readonly capacity: number,
  ) {
    if (!Number.isInteger(capacity) || capacity < 2) throw new RangeError("capacity must be an integer >= 2");
    this.xs = new Float64Array(capacity);
    this.ys = new Float64Array(capacity);
  }

  get length(): number {
    return this.count;
  }

  /** Appends a point; once full the oldest point is dropped. A NaN y leaves a gap in the line. */
  push(x: number, y: number): void {
    const i = (this.start + this.count) % this.capacity;
    this.xs[i] = x;
    this.ys[i] = y;
    if (this.count < this.capacity) this.count++;
    else this.start = (this.start + 1) % this.capacity;
  }

  /** Point `i` counted from the oldest. */
  x(i: number): number {
    return this.xs[(this.start + i) % this.capacity] as number;
  }

  y(i: number): number {
    return this.ys[(this.start + i) % this.capacity] as number;
  }

  /** Replaces every point, for a fixed reference curve. Keeps the last `capacity` points if there are more. */
  replace(xs: ArrayLike<number>, ys: ArrayLike<number>): void {
    if (xs.length !== ys.length) throw new RangeError("xs and ys must have the same length");
    this.clear();
    for (let i = Math.max(0, xs.length - this.capacity); i < xs.length; i++) this.push(xs[i] as number, ys[i] as number);
  }

  clear(): void {
    this.start = 0;
    this.count = 0;
  }
}

export interface PlotRange {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface RangeOptions {
  /** Fixed x range. Otherwise it follows the data. */
  x?: readonly [number, number];
  /** Fixed y range. Otherwise it follows the data. */
  y?: readonly [number, number];
  /** Show only the last `xWindow` of x (a scrolling time plot). Ignored when `x` is fixed. */
  xWindow?: number;
  /** Fraction of the y span added above and below autoscaled data. Default 0.08. */
  padding?: number;
}

function widen(lo: number, hi: number): [number, number] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [-1, 1];
  if (hi > lo) return [lo, hi];
  const d = Math.max(Math.abs(lo) * 0.5, 1);
  return [lo - d, hi + d];
}

/** The axis ranges that show every series. Empty data gives [-1, 1] on both axes. */
export function computeRange(series: readonly PlotSeries[], options: RangeOptions = {}): PlotRange {
  let xLo = Infinity;
  let xHi = -Infinity;
  if (options.x !== undefined) {
    [xLo, xHi] = options.x;
  } else {
    for (const s of series) {
      for (let i = 0; i < s.length; i++) {
        const x = s.x(i);
        if (!Number.isFinite(x)) continue;
        if (x < xLo) xLo = x;
        if (x > xHi) xHi = x;
      }
    }
    if (options.xWindow !== undefined && xHi > -Infinity) xLo = Math.max(xLo, xHi - options.xWindow);
  }
  [xLo, xHi] = widen(xLo, xHi);

  let yLo = Infinity;
  let yHi = -Infinity;
  if (options.y !== undefined) {
    [yLo, yHi] = options.y;
  } else {
    for (const s of series) {
      for (let i = 0; i < s.length; i++) {
        const x = s.x(i);
        const y = s.y(i);
        if (!Number.isFinite(y) || x < xLo || x > xHi) continue;
        if (y < yLo) yLo = y;
        if (y > yHi) yHi = y;
      }
    }
    const hasData = yLo <= yHi;
    [yLo, yHi] = widen(yLo, yHi);
    if (hasData) {
      const pad = (yHi - yLo) * (options.padding ?? 0.08);
      yLo -= pad;
      yHi += pad;
    }
  }
  [yLo, yHi] = widen(yLo, yHi);
  return { xMin: xLo, xMax: xHi, yMin: yLo, yMax: yHi };
}

/** "Nice" tick values (1, 2, 5 × 10ⁿ steps) inside [min, max], about `target` of them. */
export function niceTicks(min: number, max: number, target = 5): number[] {
  if (!(max > min)) return [];
  const raw = (max - min) / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
  const ticks: number[] = [];
  for (let k = Math.ceil(min / step - 1e-9); k * step <= max + step * 1e-9; k++) {
    ticks.push(Number((k * step).toPrecision(12)));
  }
  return ticks;
}

/** The pixel rectangle that holds the curves. */
export interface PlotArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Data → pixel x. */
export function toPixelX(range: PlotRange, area: PlotArea, x: number): number {
  return area.left + ((x - range.xMin) / (range.xMax - range.xMin)) * area.width;
}

/** Data → pixel y (up is smaller). */
export function toPixelY(range: PlotRange, area: PlotArea, y: number): number {
  return area.top + (1 - (y - range.yMin) / (range.yMax - range.yMin)) * area.height;
}
