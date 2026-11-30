import { BufferAttribute, BufferGeometry } from "three";

/** Samples along the spiral; more makes the coils smoother. */
export const SPIRAL_SAMPLES = 168;
/** Vertices per sample: front face (outer, inner), outer face (+z, -z), inner face (+z, -z). */
const PER_SAMPLE = 6;

export interface SpiralShape {
  /** Radius of the coil nearest the arbor, in metres. */
  inner: number;
  /** Radius of the coil against the barrel wall. */
  outer: number;
  /** Strip height along the axis. */
  width: number;
  /** Strip thickness in the plane of the coils. */
  thickness: number;
  /** Turns of strip from arbor to wall. */
  turns: number;
  /** 1 spaces the coils evenly (relaxed spring); larger packs them towards the arbor (wound spring). */
  tightness: number;
}

/** An empty spiral strip: indices are set once, `shapeSpiral` fills the positions. The strip runs counter-clockwise outwards about +z. */
export function createSpiralGeometry(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(SPIRAL_SAMPLES * PER_SAMPLE * 3), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(SPIRAL_SAMPLES * PER_SAMPLE * 3), 3));
  const index: number[] = [];
  for (let i = 0; i < SPIRAL_SAMPLES - 1; i++) {
    const a = i * PER_SAMPLE;
    const b = a + PER_SAMPLE;
    // Front face (+z): inner 1, outer 0.
    index.push(a + 1, a + 0, b + 0, a + 1, b + 0, b + 1);
    // Outer face: +z at 2, -z at 3.
    index.push(a + 2, b + 3, b + 2, a + 2, a + 3, b + 3);
    // Inner face, facing the arbor: +z at 4, -z at 5.
    index.push(a + 4, b + 4, b + 5, a + 4, b + 5, a + 5);
  }
  geometry.setIndex(index);
  return geometry;
}

/** Writes the strip's shape into a geometry made by `createSpiralGeometry`. */
export function shapeSpiral(geometry: BufferGeometry, shape: SpiralShape): void {
  const position = geometry.getAttribute("position") as BufferAttribute;
  const normal = geometry.getAttribute("normal") as BufferAttribute;
  const h = shape.width / 2;
  for (let i = 0; i < SPIRAL_SAMPLES; i++) {
    const t = i / (SPIRAL_SAMPLES - 1);
    const angle = 2 * Math.PI * shape.turns * t;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const r = shape.inner + (shape.outer - shape.inner - shape.thickness) * t ** shape.tightness;
    const ro = r + shape.thickness;
    const v = i * PER_SAMPLE;
    position.setXYZ(v + 0, ro * c, ro * s, h);
    position.setXYZ(v + 1, r * c, r * s, h);
    position.setXYZ(v + 2, ro * c, ro * s, h);
    position.setXYZ(v + 3, ro * c, ro * s, -h);
    position.setXYZ(v + 4, r * c, r * s, h);
    position.setXYZ(v + 5, r * c, r * s, -h);
    normal.setXYZ(v + 0, 0, 0, 1);
    normal.setXYZ(v + 1, 0, 0, 1);
    normal.setXYZ(v + 2, c, s, 0);
    normal.setXYZ(v + 3, c, s, 0);
    normal.setXYZ(v + 4, -c, -s, 0);
    normal.setXYZ(v + 5, -c, -s, 0);
  }
  position.needsUpdate = true;
  normal.needsUpdate = true;
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
}
