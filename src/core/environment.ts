import { Camera, PMREMGenerator, Scene } from "three";
import type { Texture, WebGLCubeRenderTarget, WebGLRenderer } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** How the generator allocates its cube render targets. three.js does not declare these, but PMREMGenerator calls them itself. */
interface TargetAllocation {
  _sourceTarget: WebGLCubeRenderTarget | null;
  _allocateTarget(): WebGLCubeRenderTarget;
  _getSourceTarget(depthBuffer?: boolean): WebGLCubeRenderTarget;
}

const base = PMREMGenerator.prototype as unknown as TargetAllocation;

/** Whether three.js still allocates its cube render targets through the hooks that `ClearedPMREMGenerator` extends. */
export function hasTargetAllocationHooks(): boolean {
  return typeof base._allocateTarget === "function" && typeof base._getSourceTarget === "function";
}

/**
 * A PMREM generator whose cube render targets are cleared, every face at every mip level, before anything
 * is drawn into or mipmapped from them. Firefox reports each cube face that is first read uninitialised as
 * a WebGL warning, and R20 allows no console warnings. The generated environment is unchanged.
 */
export class ClearedPMREMGenerator extends PMREMGenerator {
  constructor(private readonly gl: WebGLRenderer) {
    super(gl);
  }

  /** The prefiltered result already has an explicit mip chain, so clearing it writes every level. */
  _allocateTarget(): WebGLCubeRenderTarget {
    const target = base._allocateTarget.call(this);
    this.clear(target, target.texture.mipmaps.length);
    return target;
  }

  /**
   * Allocating a mipmapped cube target also generates its mips, which reads every face before anything was
   * drawn. So mipmap generation is held off while the target is allocated and cleared, then run once over
   * the cleared faces, which leaves the chain complete for sampling.
   */
  _getSourceTarget(depthBuffer = false): WebGLCubeRenderTarget {
    const before = (this as unknown as TargetAllocation)._sourceTarget;
    const target = base._getSourceTarget.call(this, depthBuffer);
    if (target !== before) {
      target.texture.generateMipmaps = false;
      this.clear(target, 1);
      target.texture.generateMipmaps = true;
      const previous = this.gl.getRenderTarget();
      this.gl.setRenderTarget(target);
      this.gl.render(new Scene(), new Camera());
      this.gl.setRenderTarget(previous);
    }
    return target;
  }

  private clear(target: WebGLCubeRenderTarget, levels: number): void {
    const previous = this.gl.getRenderTarget();
    for (let level = 0; level < levels; level++) {
      for (let face = 0; face < 6; face++) {
        this.gl.setRenderTarget(target, face, level);
        this.gl.clear();
      }
    }
    this.gl.setRenderTarget(previous);
  }
}

/** A procedural room for metal and glass to reflect, prefiltered for image-based lighting. No image is loaded. */
export function createEnvironment(renderer: WebGLRenderer): Texture {
  const generator = new ClearedPMREMGenerator(renderer);
  const environment = generator.fromScene(new RoomEnvironment(), 0.04).texture;
  generator.dispose();
  return environment;
}
