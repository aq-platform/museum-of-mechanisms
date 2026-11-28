import { BufferAttribute, BufferGeometry } from "three";
import type { PitchPoint } from "./model";

/** A toothed ring cut from a pitch line: the flex spline (teeth outward, pitch line deformed) or the circular spline (teeth inward). */
export interface RingSpec {
  readonly teeth: number;
  /** Thickness along the axis, in metres. */
  readonly height: number;
  /** Offsets from the pitch line along the outward normal, in metres: tooth root, tooth tip, and the plain face of the ring. */
  readonly root: number;
  readonly tip: number;
  readonly plain: number;
  /** Half-width of a tooth at its root and at its tip, as a fraction of the pitch. */
  readonly rootHalf: number;
  readonly tipHalf: number;
  readonly teethOutward: boolean;
}

/** Gives the point of the pitch line, and its normal, at the material angle `alpha`. */
export type PitchLine = (alpha: number, out: PitchPoint) => void;

const PER_TOOTH = 4;
const PER_POINT = 8;

export interface Ring {
  readonly geometry: BufferGeometry;
  /** Moves every vertex to where the pitch line puts it; `phase` is the angle of tooth 0 when the ring is round. */
  update(line: PitchLine, phase: number): void;
}

export function createRing(spec: RingSpec): Ring {
  const points = spec.teeth * PER_TOOTH;
  const position = new BufferAttribute(new Float32Array(points * PER_POINT * 3), 3);
  const indices: number[] = [];
  for (let k = 0; k < points; k++) {
    const a = k * PER_POINT;
    const b = ((k + 1) % points) * PER_POINT;
    // Outer wall (normal away from the axis), inner wall (towards it), top (+z) and bottom (-z).
    indices.push(a, b, b + 1, a, b + 1, a + 1);
    indices.push(a + 2, b + 3, b + 2, a + 2, a + 3, b + 3);
    indices.push(a + 5, a + 4, b + 4, a + 5, b + 4, b + 5);
    indices.push(a + 7, b + 6, a + 6, a + 7, b + 7, b + 6);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", position);
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(points * PER_POINT * 3), 3));
  geometry.setIndex(indices);

  const pitch = (2 * Math.PI) / spec.teeth;
  const local = [-spec.rootHalf, -spec.tipHalf, spec.tipHalf, spec.rootHalf].map((f) => f * pitch);
  const depth = [spec.root, spec.tip, spec.tip, spec.root];
  const p: PitchPoint = { x: 0, y: 0, nx: 0, ny: 0 };

  const put = (vertex: number, x: number, y: number, z: number): void => {
    position.setXYZ(vertex, x, y, z);
  };

  return {
    geometry,
    update(line, phase) {
      for (let k = 0; k < points; k++) {
        const tooth = Math.floor(k / PER_TOOTH);
        const slot = k % PER_TOOTH;
        line(phase + tooth * pitch + (local[slot] as number), p);
        const d = depth[slot] as number;
        const tx = p.x + p.nx * d;
        const ty = p.y + p.ny * d;
        const bx = p.x + p.nx * spec.plain;
        const by = p.y + p.ny * spec.plain;
        const [ox, oy, ix, iy] = spec.teethOutward ? [tx, ty, bx, by] : [bx, by, tx, ty];
        const v = k * PER_POINT;
        put(v, ox, oy, 0);
        put(v + 1, ox, oy, spec.height);
        put(v + 2, ix, iy, 0);
        put(v + 3, ix, iy, spec.height);
        put(v + 4, ox, oy, spec.height);
        put(v + 5, ix, iy, spec.height);
        put(v + 6, ox, oy, 0);
        put(v + 7, ix, iy, 0);
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
    },
  };
}
