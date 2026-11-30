import { describe, expect, it } from "vitest";
import { MAX_DRAWING_PIXELS, MAX_VIEWPORT, MIN_VIEWPORT, Viewport, fitViewport } from "./viewport";
import type { ViewportHost, ViewportSize } from "./viewport";

describe("fitViewport (R19)", () => {
  it("fits the smallest window at density 1 and 2", () => {
    expect(fitViewport(1280, 720, 1, 2)).toEqual({ width: 1280, height: 720, pixelRatio: 1, aspect: 1280 / 720 });
    expect(fitViewport(MIN_VIEWPORT.width, MIN_VIEWPORT.height, 2, 2).pixelRatio).toBe(2);
  });

  it("caps the ratio by the quality level", () => {
    expect(fitViewport(1920, 1080, 3, 1.5).pixelRatio).toBe(1.5);
    expect(fitViewport(1920, 1080, 3, 1).pixelRatio).toBe(1);
  });

  it("keeps the drawing buffer within the pixel budget at 3840×2160, even on a dense display", () => {
    const s = fitViewport(MAX_VIEWPORT.width, MAX_VIEWPORT.height, 2, 2);
    expect(s.width).toBe(3840);
    expect(s.pixelRatio).toBeCloseTo(1);
    expect(s.width * s.pixelRatio * s.height * s.pixelRatio).toBeLessThanOrEqual(MAX_DRAWING_PIXELS * 1.0001);
  });

  it("clamps a degenerate window so the aspect is never NaN or infinite", () => {
    const s = fitViewport(0, 0, 0, 2);
    expect(s).toEqual({ width: 1, height: 1, pixelRatio: 1, aspect: 1 });
    expect(Number.isFinite(fitViewport(Number.NaN, 700, Number.NaN, 2).aspect)).toBe(true);
  });
});

class FakeHost implements ViewportHost {
  innerWidth = 1280;
  innerHeight = 720;
  devicePixelRatio = 1;
  resize: Array<() => void> = [];
  density: Array<() => void> = [];
  queries: string[] = [];
  addEventListener(_type: "resize", listener: () => void): void {
    this.resize.push(listener);
  }
  removeEventListener(_type: "resize", listener: () => void): void {
    this.resize = this.resize.filter((l) => l !== listener);
  }
  matchMedia(query: string) {
    this.queries.push(query);
    return {
      addEventListener: (_t: "change", l: () => void) => {
        this.density.push(l);
      },
      removeEventListener: (_t: "change", l: () => void) => {
        this.density = this.density.filter((x) => x !== l);
      },
    };
  }
}

describe("Viewport", () => {
  it("follows window resizes and only emits on a real change", () => {
    const host = new FakeHost();
    const vp = new Viewport(host, 2);
    const seen: ViewportSize[] = [];
    vp.changes.on((s) => seen.push(s));
    host.resize.forEach((l) => l());
    expect(seen).toHaveLength(0);
    host.innerWidth = 3840;
    host.innerHeight = 2160;
    host.resize.forEach((l) => l());
    expect(seen).toHaveLength(1);
    expect(vp.size).toMatchObject({ width: 3840, height: 2160 });
  });

  it("follows a change of pixel density without a resize event, and re-arms its query", () => {
    const host = new FakeHost();
    const vp = new Viewport(host, 2);
    expect(host.queries).toEqual(["(resolution: 1dppx)"]);
    host.devicePixelRatio = 2;
    host.density.forEach((l) => l());
    expect(vp.size.pixelRatio).toBe(2);
    expect(host.queries).toEqual(["(resolution: 1dppx)", "(resolution: 2dppx)"]);
    expect(host.density).toHaveLength(1);
  });

  it("applies a new quality cap and stops listening when disposed", () => {
    const host = new FakeHost();
    host.devicePixelRatio = 2;
    const vp = new Viewport(host, 2);
    vp.setMaxPixelRatio(1);
    expect(vp.size.pixelRatio).toBe(1);
    vp.dispose();
    expect(host.resize).toHaveLength(0);
    expect(host.density).toHaveLength(0);
  });
});
