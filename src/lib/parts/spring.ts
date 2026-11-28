import { Curve, Mesh, TubeGeometry, Vector3 } from "three";
import type { Material } from "three";

class Helix extends Curve<Vector3> {
  constructor(
    private readonly coils: number,
    private readonly radius: number,
    private readonly length: number,
  ) {
    super();
  }

  override getPoint(t: number, target = new Vector3()): Vector3 {
    const a = 2 * Math.PI * this.coils * t;
    return target.set(this.radius * Math.cos(a), this.radius * Math.sin(a), this.length * t);
  }
}

export interface SpringOptions {
  /** Number of coils. */
  coils: number;
  /** Mean coil radius, in metres. */
  radius: number;
  /** Wire radius, in metres. */
  wireRadius: number;
  /** Free length, in metres. */
  restLength: number;
  /** Spring rate in N/m. */
  stiffness: number;
}

const SEGMENTS_PER_COIL = 16;

/** Hooke's law: force along the spring axis on whatever pushes it. Positive pushes outward (compressed), negative pulls (stretched). */
export function springForce(stiffness: number, length: number, restLength: number): number {
  return stiffness * (restLength - length);
}

/** Stored energy ½·k·x², in joules. */
export function springEnergy(stiffness: number, length: number, restLength: number): number {
  return 0.5 * stiffness * (restLength - length) ** 2;
}

/** Rate of a helical spring, k = G·d⁴ / (8·D³·n) in N/m, from shear modulus (Pa), wire diameter, mean coil diameter (m) and active coils. */
export function helicalSpringRate(shearModulus: number, wireDiameter: number, coilDiameter: number, activeCoils: number): number {
  return (shearModulus * wireDiameter ** 4) / (8 * coilDiameter ** 3 * activeCoils);
}

/**
 * A coil spring drawn as a helix along +z from the origin. `setLength` re-draws the coils to the new length, so the
 * pitch changes as it is squeezed. The geometry is rebuilt only when the length changes by more than a micrometre.
 */
export class Spring {
  readonly mesh: Mesh<TubeGeometry>;
  private lengthNow: number;

  constructor(
    readonly options: SpringOptions,
    material: Material,
  ) {
    if (!(options.coils > 0) || !(options.radius > 0) || !(options.wireRadius > 0) || !(options.restLength > 0)) {
      throw new RangeError("coils, radius, wireRadius and restLength must be positive");
    }
    if (!(options.stiffness > 0)) throw new RangeError("stiffness must be positive");
    this.lengthNow = options.restLength;
    this.mesh = new Mesh(this.build(this.lengthNow), material);
    this.mesh.castShadow = true;
  }

  get length(): number {
    return this.lengthNow;
  }

  /** Force the spring exerts at its current length. */
  get force(): number {
    return springForce(this.options.stiffness, this.lengthNow, this.options.restLength);
  }

  get energy(): number {
    return springEnergy(this.options.stiffness, this.lengthNow, this.options.restLength);
  }

  /** Shortest length: coils touching. */
  get solidLength(): number {
    return this.options.coils * 2 * this.options.wireRadius;
  }

  setLength(length: number): void {
    const clamped = Math.max(this.solidLength, length);
    if (Math.abs(clamped - this.lengthNow) < 1e-6) return;
    this.lengthNow = clamped;
    this.mesh.geometry.dispose();
    this.mesh.geometry = this.build(clamped);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }

  private build(length: number): TubeGeometry {
    const { coils, radius, wireRadius } = this.options;
    return new TubeGeometry(new Helix(coils, radius, length), Math.ceil(coils * SEGMENTS_PER_COIL), wireRadius, 8, false);
  }
}
