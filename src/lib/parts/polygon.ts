/** Plain 2D polygon helpers for the part library. Polygons are arrays of vertices; the last joins back to the first. */

export interface Vec2 {
  x: number;
  y: number;
}

/** Returns the polygon rotated by `angle` about the origin, then moved to (cx, cy). */
export function transformPolygon(poly: readonly Vec2[], angle: number, cx = 0, cy = 0): Vec2[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return poly.map((p) => ({ x: cx + p.x * c - p.y * s, y: cy + p.x * s + p.y * c }));
}

export interface Bounds2 {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function polygonBounds(poly: readonly Vec2[]): Bounds2 {
  const b: Bounds2 = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of poly) {
    if (p.x < b.minX) b.minX = p.x;
    if (p.x > b.maxX) b.maxX = p.x;
    if (p.y < b.minY) b.minY = p.y;
    if (p.y > b.maxY) b.maxY = p.y;
  }
  return b;
}

function boundsOverlap(a: Bounds2, b: Bounds2): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

/** True when the open segments p1p2 and p3p4 cross each other. Touching at an end point does not count. */
export function segmentsCross(p1: Vec2, p2: Vec2, p3: Vec2, p4: Vec2): boolean {
  const d1 = (p4.x - p3.x) * (p1.y - p3.y) - (p4.y - p3.y) * (p1.x - p3.x);
  const d2 = (p4.x - p3.x) * (p2.y - p3.y) - (p4.y - p3.y) * (p2.x - p3.x);
  const d3 = (p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x);
  const d4 = (p2.x - p1.x) * (p4.y - p1.y) - (p2.y - p1.y) * (p4.x - p1.x);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** Even-odd point in polygon test. */
export function pointInPolygon(p: Vec2, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as Vec2;
    const b = poly[j] as Vec2;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** True when any edge of `a` crosses any edge of `b`. */
export function edgesCross(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  const bb = polygonBounds(b);
  for (let i = 0; i < a.length; i++) {
    const p1 = a[i] as Vec2;
    const p2 = a[(i + 1) % a.length] as Vec2;
    if (
      Math.max(p1.x, p2.x) < bb.minX ||
      Math.min(p1.x, p2.x) > bb.maxX ||
      Math.max(p1.y, p2.y) < bb.minY ||
      Math.min(p1.y, p2.y) > bb.maxY
    ) {
      continue;
    }
    for (let j = 0; j < b.length; j++) {
      if (segmentsCross(p1, p2, b[j] as Vec2, b[(j + 1) % b.length] as Vec2)) return true;
    }
  }
  return false;
}

/** True when two solid polygons share area: their edges cross, or one lies inside the other. */
export function polygonsOverlap(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  if (a.length < 3 || b.length < 3) return false;
  if (!boundsOverlap(polygonBounds(a), polygonBounds(b))) return false;
  if (edgesCross(a, b)) return true;
  return pointInPolygon(a[0] as Vec2, b) || pointInPolygon(b[0] as Vec2, a);
}

/** True when the solid `inner` is not wholly inside the hole `hole`: an edge crosses, or a vertex lies in the material. */
export function escapesHole(hole: readonly Vec2[], inner: readonly Vec2[]): boolean {
  if (edgesCross(hole, inner)) return true;
  return inner.some((p) => !pointInPolygon(p, hole));
}
