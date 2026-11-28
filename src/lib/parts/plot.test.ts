import { describe, expect, it } from "vitest";
import { drawPlot, formatTick, plotArea } from "./plot";
import type { PlotContext, PlotLayout } from "./plot";
import { computeRange, niceTicks, PlotSeries, toPixelX, toPixelY } from "./plot-data";

describe("PlotSeries", () => {
  it("keeps the newest points in order once full", () => {
    const s = new PlotSeries("a", "#fff", 4);
    for (let i = 0; i < 10; i++) s.push(i, i * i);
    expect(s.length).toBe(4);
    expect([0, 1, 2, 3].map((i) => s.x(i))).toEqual([6, 7, 8, 9]);
    expect([0, 1, 2, 3].map((i) => s.y(i))).toEqual([36, 49, 64, 81]);
  });
  it("replaces and clears", () => {
    const s = new PlotSeries("a", "#fff", 3);
    s.replace([1, 2, 3, 4, 5], [10, 20, 30, 40, 50]);
    expect([s.x(0), s.y(2)]).toEqual([3, 50]);
    expect(() => s.replace([1], [])).toThrow(RangeError);
    s.clear();
    expect(s.length).toBe(0);
  });
  it("rejects a tiny capacity", () => {
    expect(() => new PlotSeries("a", "#fff", 1)).toThrow(RangeError);
  });
});

describe("computeRange", () => {
  const sine = new PlotSeries("sin", "#fff", 101);
  for (let i = 0; i <= 100; i++) sine.push(i / 10, Math.sin(i / 10));
  it("fits the data with padding", () => {
    const r = computeRange([sine]);
    expect(r.xMin).toBe(0);
    expect(r.xMax).toBeCloseTo(10, 12);
    expect(r.yMax).toBeGreaterThan(1);
    expect(r.yMin).toBeLessThan(-1);
  });
  it("honours fixed ranges and a scrolling window", () => {
    expect(computeRange([sine], { x: [0, 5], y: [-2, 2] })).toEqual({ xMin: 0, xMax: 5, yMin: -2, yMax: 2 });
    const w = computeRange([sine], { xWindow: 2 });
    expect(w.xMin).toBeCloseTo(8, 12);
    expect(w.xMax).toBeCloseTo(10, 12);
  });
  it("copes with empty, flat and non-finite data", () => {
    expect(computeRange([])).toEqual({ xMin: -1, xMax: 1, yMin: -1, yMax: 1 });
    const flat = new PlotSeries("f", "#fff", 5);
    flat.push(0, 3);
    flat.push(1, 3);
    flat.push(2, Number.NaN);
    const r = computeRange([flat]);
    expect(r.yMax).toBeGreaterThan(r.yMin);
    expect(r.yMin).toBeLessThan(3);
    expect(Number.isFinite(r.yMax)).toBe(true);
  });
});

describe("ticks and pixels", () => {
  it("picks round tick values", () => {
    expect(niceTicks(0, 10, 5)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(niceTicks(-1, 1, 4)).toEqual([-1, -0.5, 0, 0.5, 1]);
    expect(niceTicks(1, 1)).toEqual([]);
    expect(niceTicks(0.1, 0.4, 3)).toEqual([0.1, 0.2, 0.3, 0.4]);
  });
  it("maps data corners to area corners with y up", () => {
    const range = { xMin: 0, xMax: 10, yMin: -1, yMax: 1 };
    const area = { left: 40, top: 10, width: 200, height: 100 };
    expect(toPixelX(range, area, 0)).toBe(40);
    expect(toPixelX(range, area, 10)).toBe(240);
    expect(toPixelY(range, area, 1)).toBe(10);
    expect(toPixelY(range, area, -1)).toBe(110);
    expect(toPixelY(range, area, 0)).toBe(60);
  });
  it("formats ticks compactly", () => {
    expect(formatTick(0)).toBe("0");
    expect(formatTick(0.30000000000000004)).toBe("0.3");
    expect(formatTick(123456)).toBe("1.2e+5");
  });
});

function recorder() {
  const calls: { op: string; args: unknown[]; stroke?: string }[] = [];
  const ctx = {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    textAlign: "left",
    textBaseline: "top",
  } as unknown as PlotContext & Record<string, unknown>;
  for (const op of ["clearRect", "fillRect", "beginPath", "moveTo", "lineTo", "arc", "stroke", "fill", "fillText"]) {
    ctx[op] = (...args: unknown[]) => {
      calls.push({ op, args, stroke: String(ctx.strokeStyle) });
    };
  }
  return { ctx, calls };
}

describe("drawPlot", () => {
  const layout: PlotLayout = { width: 400, height: 240, x: [0, 10], y: [-1, 1], title: "T", xLabel: "x", yLabel: "y" };

  it("draws a pushed point at its pixel position, and a newest-point marker", () => {
    const s = new PlotSeries("s", "#ff0000", 10);
    s.push(0, -1);
    s.push(5, 0);
    s.push(10, 1);
    const { ctx, calls } = recorder();
    const range = drawPlot(ctx, [s], layout);
    const area = plotArea(layout);
    expect(range).toEqual({ xMin: 0, xMax: 10, yMin: -1, yMax: 1 });
    const line = calls.filter((c) => c.stroke === "#ff0000" && (c.op === "moveTo" || c.op === "lineTo"));
    expect(line.map((c) => c.op)).toEqual(["moveTo", "lineTo", "lineTo"]);
    expect(line[0]!.args).toEqual([area.left, area.top + area.height]);
    expect(line[1]!.args).toEqual([area.left + area.width / 2, area.top + area.height / 2]);
    expect(line[2]!.args).toEqual([area.left + area.width, area.top]);
    const marker = calls.find((c) => c.op === "arc")!;
    expect(marker.args[0]).toBe(area.left + area.width);
    expect(marker.args[1]).toBe(area.top);
  });

  it("follows new data: the marker moves when a point is pushed", () => {
    const s = new PlotSeries("s", "#00ff00", 10);
    s.push(2, 0);
    const first = recorder();
    drawPlot(first.ctx, [s], layout);
    s.push(8, 0.5);
    const second = recorder();
    drawPlot(second.ctx, [s], layout);
    expect(first.calls.find((c) => c.op === "arc")!.args[0]).not.toBe(second.calls.find((c) => c.op === "arc")!.args[0]);
  });

  it("breaks the line at a gap and draws the caller's labels", () => {
    const s = new PlotSeries("", "#0000ff", 10);
    s.push(1, 0);
    s.push(2, Number.NaN);
    s.push(3, 0);
    s.push(4, 0);
    const { ctx, calls } = recorder();
    drawPlot(ctx, [s], layout);
    const line = calls.filter((c) => c.stroke === "#0000ff" && (c.op === "moveTo" || c.op === "lineTo")).map((c) => c.op);
    expect(line).toEqual(["moveTo", "moveTo", "lineTo"]);
    const texts = calls.filter((c) => c.op === "fillText").map((c) => c.args[0]);
    expect(texts).toEqual(expect.arrayContaining(["T", "x", "y"]));
  });

  it("clips values outside a fixed y range to the plot edge", () => {
    const s = new PlotSeries("s", "#123456", 4);
    s.push(5, 100);
    const { ctx, calls } = recorder();
    drawPlot(ctx, [s], layout);
    const m = calls.find((c) => c.op === "moveTo" && c.stroke === "#123456")!;
    expect(m.args[1]).toBe(plotArea(layout).top);
  });
});
