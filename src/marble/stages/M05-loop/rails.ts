import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import { RAIL, RAIL_SEAT } from "../../rail";
import { TRACK, LOOP_FIRST, LOOP_LAST } from "./track";

/** Continuous swept rods have shared vertices at bends, so the keeper cannot pinch a ball at a capsule end. */
export function railGeometries(): BufferGeometry[] {
  const frames = TRACK.map((p, i) => {
    const tangent = TRACK[Math.min(i + 1, TRACK.length - 1)]!.clone().sub(TRACK[Math.max(0, i - 1)]!).normalize();
    const angle = Math.max(0, Math.min(1, (i - LOOP_FIRST) / (LOOP_LAST - LOOP_FIRST))) * 2 * Math.PI;
    const normal = new Vector3(-Math.sin(angle), Math.cos(angle), 0);
    const side = tangent.clone().cross(normal).normalize();
    return { p, side, up: side.clone().cross(tangent).normalize() };
  });
  const offsets = [
    [-RAIL_SEAT, -RAIL.gauge / 2], [-RAIL_SEAT, RAIL.gauge / 2],
    [RAIL_SEAT, -RAIL.gauge / 2], [RAIL_SEAT, RAIL.gauge / 2],
    [0.003, -0.019], [0.003, 0.019],
  ];
  return offsets.map(([height, lateral], rod) => {
    const centres = frames.map((f, i) => {
      const keeper = rod === 2 || rod === 3;
      const loop = i >= LOOP_FIRST && i <= LOOP_LAST;
      const brake = i >= TRACK.length - 3 && i <= TRACK.length - 2;
      // A 0.5 mm interference fit loads the short brake keeper; it opens again before the standard exit rail.
      const clearance = keeper ? (brake ? -0.0005 : loop ? 0 : 0.006) : 0;
      return f.p.clone().addScaledVector(f.up, height! + clearance).addScaledVector(f.side, lateral!);
    });
    const vertices: number[] = [];
    const indices: number[] = [];
    const sides = 16;
    centres.forEach((centre, i) => {
      const tangent = centres[Math.min(i + 1, centres.length - 1)]!.clone().sub(centres[Math.max(0, i - 1)]!).normalize();
      const u = frames[i]!.up.clone().addScaledVector(tangent, -frames[i]!.up.dot(tangent)).normalize();
      const v = tangent.clone().cross(u).normalize();
      for (let j = 0; j < sides; j++) {
        const angle = j * 2 * Math.PI / sides;
        const point = centre.clone().addScaledVector(u, RAIL.rodRadius * Math.cos(angle))
          .addScaledVector(v, RAIL.rodRadius * Math.sin(angle));
        vertices.push(point.x, point.y, point.z);
        if (i > 0) {
          const a = (i - 1) * sides + j;
          const b = (i - 1) * sides + (j + 1) % sides;
          const c = i * sides + j;
          const d = i * sides + (j + 1) % sides;
          indices.push(a, b, c, b, d, c);
        }
      }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  });
}
