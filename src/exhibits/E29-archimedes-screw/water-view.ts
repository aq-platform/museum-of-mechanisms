/**
 * Draws a ParticleWater (water.ts) as one instanced mesh of small spheres. Exhibit E31 reuses it.
 *
 * `new WaterMesh(water, material, radius)` makes the mesh; add `.mesh` to a group and call `sync()` from the view's
 * `sync()` after the model has placed the particles. Particles that are INACTIVE are squashed to nothing.
 * The mesh sits `radius` above its parent and every instance is lowered by the same amount, so the geometry's own
 * bounding box (which the framework measures) stays above the parent's floor.
 */
import { Color, IcosahedronGeometry, InstancedMesh, Matrix4 } from "three";
import type { Material } from "three";
import { INACTIVE } from "./water";
import type { ParticleWater } from "./water";

const TINT = new Color(0x4aa3ff);

export class WaterMesh {
  readonly mesh: InstancedMesh;
  private readonly matrix = new Matrix4();

  constructor(
    private readonly water: ParticleWater,
    material: Material,
    private readonly radius: number,
  ) {
    this.mesh = new InstancedMesh(new IcosahedronGeometry(radius, 1), material, water.capacity);
    this.mesh.position.y = radius;
    // Particles move far beyond the geometry's own bounds, so the mesh is never culled.
    this.mesh.frustumCulled = false;
    const shade = new Color();
    for (let i = 0; i < water.capacity; i++) {
      shade.copy(TINT).multiplyScalar(0.8 + 0.2 * ((i * 0.6180339887498949) % 1));
      this.mesh.setColorAt(i, shade);
    }
    this.sync();
  }

  /** Copies the particle positions to the instances. */
  sync(): void {
    const { water, matrix, mesh } = this;
    for (let i = 0; i < water.capacity; i++) {
      if (water.state[i] === INACTIVE) matrix.makeScale(0, 0, 0);
      else matrix.makeTranslation(water.x[i] as number, (water.y[i] as number) - this.radius, water.z[i] as number);
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
}
