import { ExtrudeGeometry, Mesh, Path, Shape, Vector2 } from "three";
import type { Material } from "three";
import { gearDimensions, gearOutline } from "./involute";
import type { GearDimensions, GearSpec } from "./involute";

export interface GearGeometryOptions {
  /** Face width along z, in metres. Default 3 modules × 3. */
  thickness?: number;
  /** Radius of the central hole for a shaft. Default 0 (solid). */
  bore?: number;
  /** For an internal gear: radius of the ring's outside surface. Default root radius + 3 modules. */
  outerRadius?: number;
}

function circlePath<T extends Path>(path: T, r: number, clockwise: boolean): T {
  path.absarc(0, 0, r, 0, Math.PI * 2, clockwise);
  return path;
}

/** Extruded gear geometry centred on the origin, axis along z, tooth 0 on +x. */
export function gearGeometry(spec: GearSpec, options: GearGeometryOptions = {}): ExtrudeGeometry {
  const dims = gearDimensions(spec);
  const thickness = options.thickness ?? spec.module * 9;
  const outline = gearOutline(spec);
  let shape: Shape;
  if (spec.internal === true) {
    shape = circlePath(new Shape(), options.outerRadius ?? dims.rootRadius + spec.module * 3, false);
    shape.holes.push(new Path(outline.map((p) => new Vector2(p.x, p.y))));
  } else {
    shape = new Shape(outline.map((p) => new Vector2(p.x, p.y)));
    const bore = options.bore ?? 0;
    if (bore > 0) {
      if (bore >= dims.rootRadius) throw new RangeError("bore must be smaller than the root radius");
      shape.holes.push(circlePath(new Path(), bore, true));
    }
  }
  const geometry = new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, steps: 1 });
  geometry.translate(0, 0, -thickness / 2);
  return geometry;
}

/** A gear mesh that turns about its own z axis. `angle` is the rotation of the outline frame (tooth 0 on +x at angle 0). */
export class Gear {
  readonly mesh: Mesh<ExtrudeGeometry>;
  readonly dimensions: GearDimensions;

  constructor(
    readonly spec: GearSpec,
    material: Material,
    options: GearGeometryOptions = {},
  ) {
    this.dimensions = gearDimensions(spec);
    this.mesh = new Mesh(gearGeometry(spec, options), material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  get angle(): number {
    return this.mesh.rotation.z;
  }

  setAngle(angle: number): void {
    this.mesh.rotation.z = angle;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}
