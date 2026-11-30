import { describe, expect, it } from "vitest";
import type { WebGLCubeRenderTarget, WebGLRenderer } from "three";
import { ClearedPMREMGenerator, hasTargetAllocationHooks } from "./environment";

interface Binding {
  readonly target: WebGLCubeRenderTarget | null;
  readonly face: number | undefined;
  readonly level: number | undefined;
}

/** A renderer that records what is bound and cleared. */
function recordingRenderer(): { renderer: WebGLRenderer; clears: Binding[]; renders: Binding[] } {
  let current: Binding = { target: null, face: undefined, level: undefined };
  const clears: Binding[] = [];
  const renders: Binding[] = [];
  const renderer = {
    getRenderTarget: () => current.target,
    setRenderTarget: (target: WebGLCubeRenderTarget | null, face?: number, level?: number) => {
      current = { target, face, level };
    },
    clear: () => clears.push(current),
    render: () => renders.push(current),
  };
  return { renderer: renderer as unknown as WebGLRenderer, clears, renders };
}

describe("ClearedPMREMGenerator", () => {
  it("still has the three.js allocation hooks it extends", () => {
    expect(hasTargetAllocationHooks()).toBe(true);
  });

  it("clears every face at every mip level of the prefiltered target before it is used", () => {
    const { renderer, clears } = recordingRenderer();
    const generator = new ClearedPMREMGenerator(renderer) as unknown as {
      _setSize(size: number): void;
      _allocateTarget(): WebGLCubeRenderTarget;
    };
    generator._setSize(256);
    const target = generator._allocateTarget();
    const levels = target.texture.mipmaps.length;
    expect(levels).toBeGreaterThan(1);
    expect(clears).toHaveLength(6 * levels);
    for (let level = 0; level < levels; level++) {
      for (let face = 0; face < 6; face++) {
        expect(clears).toContainEqual({ target, face, level });
      }
    }
  });

  it("clears every face of the source target, then mipmaps it once, with mipmap generation held off meanwhile", () => {
    const { renderer, clears, renders } = recordingRenderer();
    const generator = new ClearedPMREMGenerator(renderer) as unknown as {
      _setSize(size: number): void;
      _getSourceTarget(depthBuffer?: boolean): WebGLCubeRenderTarget;
    };
    generator._setSize(256);
    const target = generator._getSourceTarget(true);
    expect(clears.map((c) => c.face)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(clears.every((c) => c.target === target && c.level === 0)).toBe(true);
    expect(renders).toHaveLength(1);
    expect(target.texture.generateMipmaps).toBe(true);
    // The same target is reused, not cleared again.
    expect(generator._getSourceTarget(true)).toBe(target);
    expect(clears).toHaveLength(6);
  });
});
