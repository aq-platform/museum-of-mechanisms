// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { LivePlot } from "./plot";

describe("LivePlot", () => {
  it("routes pushed points to its series and reports the drawn range", () => {
    const plot = new LivePlot({ width: 300, height: 200, x: [0, 4], capacity: 8 });
    const calls: string[] = [];
    const fake = new Proxy({}, { get: (_t, op: string) => (op === "measureText" ? () => ({ width: 1 }) : () => calls.push(op)), set: () => true });
    plot.canvas.getContext = (() => fake) as unknown as typeof plot.canvas.getContext;
    plot.addSeries("a", "#f00");
    plot.addSeries("b", "#0f0", 3);
    for (let i = 0; i < 5; i++) {
      plot.push(0, i, i * 2);
      plot.push(1, i, -i);
    }
    expect(plot.series[0]!.length).toBe(5);
    expect(plot.series[1]!.length).toBe(3);
    plot.draw();
    expect(plot.range.xMin).toBe(0);
    expect(plot.range.yMax).toBeGreaterThan(8);
    expect(calls).toContain("stroke");
    expect(() => plot.push(2, 0, 0)).toThrow(RangeError);
    plot.clear();
    expect(plot.series[0]!.length).toBe(0);
  });
  it("throws a clear error when the canvas has no 2D context", () => {
    const plot = new LivePlot();
    plot.canvas.getContext = (() => null) as unknown as typeof plot.canvas.getContext;
    expect(() => plot.draw()).toThrow("2D canvas is not available");
  });
});
